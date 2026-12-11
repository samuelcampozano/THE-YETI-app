import { mkdir, readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { generateEphemeralPassphrase } from './_lib/random-credential.mjs'
import { createClient } from '@supabase/supabase-js'

const siteUrl = 'https://samuelcampozano.github.io/THE-YETI-app/'
const handles = [
  'BrisaMurcielago#14', 'YetiCostero#88', 'GlaciarVerde#09', 'ManabiPuro#51',
  'SolCostero#21', 'MareaClara#64', 'BrisaAzul#108', 'YetiPacifico#93',
  'EcoEsteros#45', 'HieloVerde#17',
]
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

function completeLocales(value) {
  return Boolean(value && locales.every((locale) => typeof value[locale] === 'string' && value[locale].trim()))
}

async function parseJson(response) {
  try { return await response.json() } catch { return null }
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

async function publicBundleTexts() {
  const response = await fetch(siteUrl, { signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(`Production site returned HTTP ${response.status}.`)
  const html = await response.text()
  const assets = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/g)].map((match) => new URL(match[1], siteUrl).toString())
  return Promise.all(assets.map(async (url) => {
    const asset = await fetch(url, { signal: AbortSignal.timeout(20_000) })
    if (!asset.ok) throw new Error(`A production script returned HTTP ${asset.status}.`)
    return asset.text()
  }))
}

async function main() {
  await mkdir('/tmp/yetipure-sui-audit', { recursive: true })
  const [privateEnv, localEnv] = await Promise.all([
    readFile('.env', 'utf8').then(parseEnv),
    readFile('.env.local', 'utf8').then(parseEnv),
  ])
  const supabaseUrl = localEnv.get('vitesupabaseurl')
  const publishableKey = localEnv.get('vitesupabasepublishablekey') ?? localEnv.get('vitesupabaseanonkey')
  const serviceKey = localEnv.get('supabaseservicerolekey')
  const managementToken = privateEnv.get('supabaseaccesstoken')
  if (!supabaseUrl || !publishableKey || !serviceKey || !managementToken) throw new Error('Live Supabase settings are incomplete.')

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const anonymous = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const origin = new URL(siteUrl).origin
  const functionUrl = (name) => `${supabaseUrl}/functions/v1/${name}`
  const anonymousHeaders = { apikey: publishableKey, 'Content-Type': 'application/json', Origin: origin }

  const { data: acts, error: actsError } = await admin.from('purity_acts').select('id,author_name,image_url,proof_sha256,translations,impact_badges,caption,created_at').in('author_name', handles).order('created_at', { ascending: false })
  if (actsError) throw new Error('Could not read the existing Manta acts.')
  const actRows = acts ?? []
  const actIds = actRows.map((act) => act.id)
  const { data: comments, error: commentsError } = await admin.from('purity_comments').select('id,act_id,body,translations').in('act_id', actIds).order('created_at', { ascending: true })
  if (commentsError) throw new Error('Could not read the existing Manta comments.')
  const commentRows = comments ?? []
  const { count: totalActs, error: totalActsError } = await admin.from('purity_acts').select('id', { count: 'exact', head: true })
  const { count: totalComments, error: totalCommentsError } = await admin.from('purity_comments').select('id', { count: 'exact', head: true })
  if (totalActsError || totalCommentsError) throw new Error('Could not confirm live post and comment totals.')
  record('Existing Manta feed remains intact', actRows.length === 10 && commentRows.length === 23 && totalActs === 10 && totalComments === 23, `${actRows.length} acts; ${commentRows.length} comments`)
  record('Existing acts have deterministic SHA-256 proofs', actRows.length === 10 && actRows.every((act) => /^[a-f0-9]{64}$/i.test(act.proof_sha256 ?? '')), `${actRows.filter((act) => /^[a-f0-9]{64}$/i.test(act.proof_sha256 ?? '')).length}/10 hashes`)
  record('Existing posts and comments have four translations', actRows.every((act) => completeLocales(act.translations)) && commentRows.every((comment) => completeLocales(comment.translations)))

  const sourceFiles = (await Promise.all(['src', 'supabase/functions'].map((path) => listSourceFiles(path)))).flat()
  const sourceText = (await Promise.all(sourceFiles.map((path) => readFile(path, 'utf8')))).join('\n')
  const legacyPatterns = [
    /from\s+['"]@mysten\/dapp-kit['"]/, /from\s+['"]@mysten\/sui\.js(?:\/|['"])/,
    /\bSuiJsonRpcClient\b/, /\bgetJsonRpcFullnodeUrl\b/, /\.getOwnedObjects\s*\(/,
    /\.getTransactionBlock\s*\(/, /suix_queryEvents/, /sui_getObject/,
  ]
  record('App and Edge Functions contain no deprecated Sui JSON-RPC APIs', legacyPatterns.every((pattern) => !pattern.test(sourceText)))
  record('Wallet-link source requires explicit network alias checks', /checkAddressAliases\s*:\s*true/.test(sourceText))

  const endpointStatuses = []
  for (const name of ['sui-wallet-challenge', 'sui-wallet-link']) {
    const response = await fetch(functionUrl(name), {
      method: 'POST', headers: anonymousHeaders, body: JSON.stringify({}), signal: AbortSignal.timeout(15_000),
    })
    endpointStatuses.push(response.status)
    await response.arrayBuffer()
  }
  record('Unauthenticated Sui wallet functions return 401', endpointStatuses.every((status) => status === 401), endpointStatuses.join('/') + ' HTTP')

  const sampleAct = actRows[0]
  const anonHeaders = { apikey: publishableKey, 'Content-Type': 'application/json', Prefer: 'return=representation' }
  const rawActResponse = await fetch(`${supabaseUrl}/rest/v1/purity_acts`, {
    method: 'POST', headers: anonHeaders,
    body: JSON.stringify({ author_name: `SuiAudit${randomUUID().slice(0, 6)}`, author_color: '#0EA5E9', category: 'good_deed', caption: 'A small cleanup by the shore.', location: 'Manta', image_url: sampleAct?.image_url ?? 'https://example.invalid/image.jpg', source_lang: 'en', translations: { en: 'A small cleanup by the shore.' } }),
    signal: AbortSignal.timeout(15_000),
  })
  const rawActText = await rawActResponse.text()
  const actInsertBlocked = [401, 403].includes(rawActResponse.status) || /row-level security|permission denied|not authorized/i.test(rawActText)
  if (rawActResponse.ok) {
    try {
      const payload = JSON.parse(rawActText)
      for (const row of Array.isArray(payload) ? payload : [payload]) if (row.id) await admin.from('purity_acts').delete().eq('id', row.id)
    } catch { /* A successful response is still recorded as a failed security check. */ }
  }
  record('Anonymous direct act insertion is blocked', actInsertBlocked, `HTTP ${rawActResponse.status}`)

  const rawCommentResponse = sampleAct ? await fetch(`${supabaseUrl}/rest/v1/purity_comments`, {
    method: 'POST', headers: anonHeaders,
    body: JSON.stringify({ act_id: sampleAct.id, author_name: 'SuiAudit', body: 'A lovely cleanup.', source_lang: 'en', translations: { en: 'A lovely cleanup.' } }),
    signal: AbortSignal.timeout(15_000),
  }) : null
  const rawCommentText = rawCommentResponse ? await rawCommentResponse.text() : ''
  const commentInsertBlocked = Boolean(rawCommentResponse && ([401, 403].includes(rawCommentResponse.status) || /row-level security|permission denied|not authorized/i.test(rawCommentText)))
  if (rawCommentResponse?.ok) {
    try { const payload = JSON.parse(rawCommentText); for (const row of Array.isArray(payload) ? payload : [payload]) if (row.id) await admin.from('purity_comments').delete().eq('id', row.id) } catch { /* Record a failed security check. */ }
  }
  record('Anonymous direct comment insertion is blocked', commentInsertBlocked, rawCommentResponse ? `HTTP ${rawCommentResponse.status}` : 'no seeded act')

  const toggleResult = await anonymous.rpc('toggle_purity_upvote', { p_act_id: sampleAct?.id ?? '00000000-0000-0000-0000-000000000000' })
  const legacyUpvoteResult = await anonymous.rpc('increment_purity_upvote', { act_id: sampleAct?.id ?? '00000000-0000-0000-0000-000000000000' })
  record('Anonymous upvote RPCs are denied', Boolean(toggleResult.error && legacyUpvoteResult.error))

  const storagePath = `audit/${randomUUID()}.png`
  const probeImage = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lC8AAAAASUVORK5CYII=', 'base64')
  const storageResponse = await fetch(`${supabaseUrl}/storage/v1/object/purity-photos/${storagePath}`, {
    method: 'POST', headers: { apikey: publishableKey, Authorization: `Bearer ${publishableKey}`, 'Content-Type': 'image/png' }, body: probeImage, signal: AbortSignal.timeout(15_000),
  })
  const storageText = await storageResponse.text()
  const storageInsertBlocked = [401, 403].includes(storageResponse.status) || /row-level security|permission denied|not authorized/i.test(storageText)
  if (storageResponse.ok) await admin.storage.from('purity-photos').remove([storagePath])
  record('Anonymous direct photo upload is blocked', storageInsertBlocked, `HTTP ${storageResponse.status}`)

  let testUserId
  let forgedSignatureRejected = false
  let quotaProfileOk = false
  try {
    const email = `sui-audit-${randomUUID()}@example.com`
    const password = generateEphemeralPassphrase()
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { handle: `SuiAudit${randomUUID().slice(0, 6)}` } })
    if (created.error || !created.data.user) throw new Error('Could not create the temporary verification account.')
    testUserId = created.data.user.id
    const { data: profile } = await admin.from('yeti_profiles').select('id,handle').eq('id', testUserId).maybeSingle()
    record('Auth signup creates the persistent Yeti profile', profile?.id === testUserId && typeof profile.handle === 'string')

    const userClient = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const signedIn = await userClient.auth.signInWithPassword({ email, password })
    if (signedIn.error || !signedIn.data.session) throw new Error('Could not sign in to the temporary verification account.')
    const accessToken = signedIn.data.session.access_token
    const { data: quota, error: quotaError } = await userClient.rpc('get_my_ai_quota')
    quotaProfileOk = !quotaError && quota?.remaining?.post === 3 && quota?.remaining?.comment === 10 && quota?.remaining?.suggest === 5
    record('New account receives the expected daily AI quota', quotaProfileOk)

    const challengeResponse = await fetch(functionUrl('sui-wallet-challenge'), {
      method: 'POST', headers: { ...anonymousHeaders, Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ suiAddress: `0x${'1'.repeat(64)}`, network: 'testnet' }), signal: AbortSignal.timeout(15_000),
    })
    const challenge = await parseJson(challengeResponse)
    let invalidResponseStatus = 0
    if (challengeResponse.ok && challenge?.nonce && challenge?.message) {
      const invalidResponse = await fetch(functionUrl('sui-wallet-link'), {
        method: 'POST', headers: { ...anonymousHeaders, Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ suiAddress: `0x${'1'.repeat(64)}`, signature: 'AA==', nonce: challenge.nonce, network: 'testnet', authKind: 'wallet' }),
        signal: AbortSignal.timeout(30_000),
      })
      invalidResponseStatus = invalidResponse.status
      await invalidResponse.arrayBuffer()
      forgedSignatureRejected = [401, 422].includes(invalidResponseStatus)
    }
    record('Authenticated forged Sui signatures are rejected', forgedSignatureRejected, challengeResponse.ok ? `HTTP ${invalidResponseStatus}` : `challenge HTTP ${challengeResponse.status}`)
  } finally {
    if (testUserId) {
      const deletion = await admin.auth.admin.deleteUser(testUserId)
      if (deletion.error) throw new Error('Temporary Sui verification account cleanup failed.')
    }
  }

  const cerebrasSource = await readFile('supabase/functions/_shared/cerebras.ts', 'utf8')
  record('Existing Cerebras gate and usage accounting remain in source', cerebrasSource.includes('isCerebrasConfigured') && cerebrasSource.includes('callCerebrasStructured') && sourceText.includes('enforceAiQuota'))

  const manifestResponse = await fetch(new URL('manifest.webmanifest', siteUrl), { signal: AbortSignal.timeout(15_000) })
  const manifestText = await manifestResponse.text()
  record('Production PWA manifest loads', manifestResponse.ok && manifestText.includes('YetiPure') && manifestText.includes('yeti-logo.png'), `HTTP ${manifestResponse.status}`)

  const bundleTexts = await publicBundleTexts()
  const secretValues = [
    privateEnv.get('supabaseaccesstoken'), privateEnv.get('githubtoken'), localEnv.get('supabaseservicerolekey'),
  ].filter((value) => typeof value === 'string' && value.length > 0)
  const secretLeak = bundleTexts.some((text) => text.includes('CEREBRAS_API_KEY') || text.includes('SUPABASE_SERVICE_ROLE_KEY') || secretValues.some((secret) => text.includes(secret)))
  record('Production JavaScript contains no private credentials', !secretLeak, `${bundleTexts.length} bundles checked`)

  const { chromium } = await import('playwright')
  const browser = await chromium.launch({ headless: true })
  const browserErrors = []
  const failedRequests = []
  const badResponses = []
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
    page.on('console', (message) => { if (message.type() === 'error') browserErrors.push(message.text()) })
    page.on('pageerror', (error) => browserErrors.push(error.message))
    page.on('requestfailed', (request) => failedRequests.push(request.url()))
    page.on('response', (response) => { if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`) })
    await page.goto(siteUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await page.waitForFunction(() => document.querySelectorAll('.feed-card').length === 10, undefined, { timeout: 30_000 })
    await page.locator('.feed-photo').evaluateAll((images) => images.forEach((image) => { image.loading = 'eager' }))
    await page.waitForFunction(() => [...document.querySelectorAll('.feed-photo')].every((image) => image.complete && image.naturalWidth > 0), undefined, { timeout: 30_000 })
    const photoCount = await page.locator('.feed-photo').count()
    record('Production feed loads all ten Manta photos', photoCount === 10)
    record('Verified proof affordance appears on the feed', await page.getByTestId('proof-details-trigger').count() >= 10)
    await page.screenshot({ path: '/tmp/yetipure-sui-audit/desktop.png', fullPage: true })

    const firstAct = actRows[0]
    const firstComment = commentRows.find((comment) => comment.act_id === firstAct?.id)
    const firstCard = page.locator('.feed-card').first()
    const firstCommentToggle = firstCard.locator('.comments-toggle')
    await firstCommentToggle.click()
    await firstCard.locator('.comment-item').first().waitFor({ state: 'visible', timeout: 15_000 })
    const localizedContentOk = []
    for (const locale of locales) {
      await page.getByRole('button', { name: locale.toUpperCase(), exact: true }).click()
      const expectedCaption = firstAct?.translations?.[locale] || firstAct?.caption
      const expectedImpact = firstAct?.impact_badges?.[locale]
      const expectedComment = firstComment?.translations?.[locale] || firstComment?.body
      await page.waitForFunction(({ caption, impact, comment }) => {
        const card = document.querySelector('.feed-card')
        return card?.querySelector('.feed-caption')?.textContent?.trim() === caption
          && card.querySelector('[data-testid="impact-badge"]')?.textContent?.trim() === impact
          && card.querySelector('.comment-item .comment-copy p')?.textContent?.trim() === comment
      }, { caption: expectedCaption, impact: expectedImpact, comment: expectedComment }, { timeout: 5_000 })
      const settledCaption = (await firstCard.locator('.feed-caption').innerText()).trim()
      const settledImpact = (await firstCard.locator('[data-testid="impact-badge"]').innerText()).trim()
      const settledComment = (await firstCard.locator('.comment-item').first().locator('.comment-copy p').innerText()).trim()
      localizedContentOk.push(settledCaption === expectedCaption && settledImpact === expectedImpact && settledComment === expectedComment)
    }
    record('Language switch translates a live caption, comment, and impact badge in all four locales', localizedContentOk.length === 4 && localizedContentOk.every(Boolean), `${localizedContentOk.filter(Boolean).length}/4 locales`)
    await page.locator('.comments-toggle').first().click()

    const proofTrigger = page.getByTestId('proof-details-trigger').first()
    if (await proofTrigger.count()) {
      await proofTrigger.click()
      const proofModal = page.getByTestId('proof-details-modal')
      await proofModal.waitFor({ state: 'visible', timeout: 8_000 })
      record('Proof Details modal opens with a populated fingerprint', await proofModal.innerText().then((text) => /[a-f0-9]{64}/i.test(text)))
      await page.screenshot({ path: '/tmp/yetipure-sui-audit/proof-modal.png' })
      await page.keyboard.press('Escape')
      await proofModal.waitFor({ state: 'hidden', timeout: 5_000 })
      record('Proof Details modal closes with Escape', true)
    } else {
      record('Proof Details modal opens with a populated fingerprint', false)
      record('Proof Details modal closes with Escape', false)
    }

    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 })
      await page.waitForTimeout(350)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      record(`Production layout has no horizontal overflow at ${width}px`, !overflow)
      if (width === 390) await page.screenshot({ path: '/tmp/yetipure-sui-audit/mobile.png', fullPage: true })
    }

    const banned = ['demo mode', 'sample data', 'mock', 'powered by supabase', 'powered by cerebras', 'ai-powered']
    const bodyText = (await page.locator('body').innerText()).toLowerCase()
    record('Production UI contains no developer or model copy', banned.every((phrase) => !bodyText.includes(phrase)))
  } finally {
    await browser.close()
  }
  record('Production browser has no failed network calls or console errors', browserErrors.length === 0 && failedRequests.length === 0 && badResponses.length === 0,
    `${browserErrors.length} console; ${failedRequests.length} failed; ${badResponses.length} HTTP errors`)

  const failed = checks.filter((check) => !check.passed)
  console.log(`RESULT ${checks.length - failed.length}/${checks.length} checks passed`)
  if (failed.length) process.exitCode = 1
}

await main()
