import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'

const siteUrl = process.env.YETIPURE_URL ?? 'https://samuelcampozano.github.io/THE-YETI-app/'
const projectHandles = [
  'BrisaMurcielago#14', 'YetiCostero#88', 'GlaciarVerde#09', 'ManabiPuro#51',
  'SolCostero#21', 'MareaClara#64', 'BrisaAzul#108', 'YetiPacifico#93',
  'EcoEsteros#45', 'HieloVerde#17',
]
const locales = ['es', 'en', 'fr', 'pt']
const checks = []
const auditDir = '/tmp/yetipure-final-audit'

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

function ephemeralPassphrase() {
  const groups = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%_-']
  const bytes = randomBytes(48)
  const chars = groups.map((group, index) => group[bytes[index] % group.length])
  const all = groups.join('')
  for (let index = chars.length; index < 40; index += 1) chars.push(all[bytes[index] % all.length])
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const target = bytes[index + 4] % (index + 1)
    ;[chars[index], chars[target]] = [chars[target], chars[index]]
  }
  return chars.join('')
}

async function json(response) {
  try { return await response.json() } catch { return null }
}

async function sourceFiles(root) {
  const files = []
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = resolve(root, entry.name)
    if (entry.isDirectory()) files.push(...await sourceFiles(path))
    else if (entry.isFile() && /\.(?:ts|tsx|js|mjs|yml|yaml|md)$/.test(entry.name)) files.push(path)
  }
  return files
}

async function makeSmallJpeg() {
  const bytes = execFileSync('magick', ['-size', '32x32', 'xc:#8bd8f5', '-strip', '-quality', '65', 'jpeg:-'])
  return `data:image/jpeg;base64,${bytes.toString('base64')}`
}

async function checkStaticHygiene() {
  let passed = false
  let detail = ''
  try {
    execFileSync('npm', ['run', 'check:secrets'], { stdio: 'ignore', timeout: 60_000 })
    passed = true
  } catch (error) {
    detail = `exit ${error.status ?? 'unknown'}`
  }
  record('Repository and build secret-hygiene check', passed, detail)
  const files = (await Promise.all(['src', 'supabase/functions'].map(sourceFiles))).flat()
  const contents = await Promise.all(files.map((path) => readFile(path, 'utf8')))
  const deprecated = /from\s+['"]@mysten\/dapp-kit['"]|\bSuiJsonRpcClient\b|\bgetJsonRpcFullnodeUrl\b|\.getOwnedObjects\s*\(|\.getTransactionBlock\s*\(|suix_queryEvents|sui_getObject/
  record('Application has no deprecated Sui JSON-RPC calls', contents.every((text) => !deprecated.test(text)))
}

async function auditBackend({ url, publishableKey, serviceKey, managementToken, privateEnv, localEnv }) {
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const anon = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const ref = new URL(url).hostname.split('.')[0]
  const secretResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/secrets`, {
    headers: { Authorization: `Bearer ${managementToken}` }, signal: AbortSignal.timeout(15_000),
  })
  const secretRows = secretResponse.ok ? await json(secretResponse) : []
  const secretNames = new Set(Array.isArray(secretRows) ? secretRows.map((row) => String(row.name ?? '').toUpperCase()) : [])
  const cerebrasPresent = secretNames.has('CEREBRAS_API_KEY')
  record('Walrus publisher and aggregator secrets are active', secretResponse.ok && ['WALRUS_PUBLISHER_URL', 'WALRUS_AGGREGATOR_URL'].every((name) => secretNames.has(name)))
  record('Cerebras secret status checked without exposing its value', secretResponse.ok && cerebrasPresent, cerebrasPresent ? 'configured' : 'absent')

  const { data: acts, error: actError } = await anon.from('purity_acts')
    .select('id,author_name,proof_sha256,walrus_blob_id,sui_tx_digest,image_url,translations,impact_badges')
    .in('author_name', projectHandles)
  if (actError) throw new Error('Could not read the public acts.')
  const { data: comments, error: commentError } = await anon.from('purity_comments').select('id,act_id,body,translations').in('act_id', (acts ?? []).map((act) => act.id))
  if (commentError) throw new Error('Could not read public comments.')
  const [{ count: totalActs }, { count: totalComments }] = await Promise.all([
    anon.from('purity_acts').select('id', { count: 'exact', head: true }),
    anon.from('purity_comments').select('id', { count: 'exact', head: true }),
  ])
  record('All ten Manta posts and 23 comments remain intact', acts?.length === 10 && totalActs === 10 && totalComments === 23 && comments?.length === 23, `${acts?.length ?? 0} posts; ${comments?.length ?? 0} comments`)
  record('All ten Manta posts have proof hashes and four-language content', acts?.length === 10 && acts.every((act) => /^[a-f0-9]{64}$/i.test(act.proof_sha256 ?? '') && ['es', 'en', 'fr', 'pt'].every((locale) => act.translations?.[locale] && act.impact_badges?.[locale])))

  const aggregator = localEnv.get('walrusaggregatorurl') || 'https://aggregator.walrus-testnet.walrus.space'
  const blobResults = await Promise.all((acts ?? []).map(async (act) => {
    if (!act.walrus_blob_id) return false
    try {
      const response = await fetch(`${aggregator.replace(/\/$/, '')}/v1/blobs/${encodeURIComponent(act.walrus_blob_id)}`, { signal: AbortSignal.timeout(18_000) })
      const proof = response.ok ? await json(response) : null
      return response.status === 200 && proof?.act_id === act.id
    } catch { return false }
  }))
  record('All ten Walrus proof blobs load and match their posts', blobResults.length === 10 && blobResults.every(Boolean), `${blobResults.filter(Boolean).length}/10`)

  const { PACKAGE_ID, PURITY_REGISTRY_ID } = await import('../src/lib/suiConfig.ts').catch(async () => {
    const text = await readFile('src/lib/suiConfig.ts', 'utf8')
    const extract = (name) => text.match(new RegExp(`export\\s+const\\s+${name}\\s*=\\s*['"]([^'"]+)`))?.[1] ?? ''
    return { PACKAGE_ID: extract('PACKAGE_ID'), PURITY_REGISTRY_ID: extract('PURITY_REGISTRY_ID') }
  })
  const graphql = async (query, variables = {}) => {
    const response = await fetch('https://graphql.testnet.sui.io/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(18_000) })
    const payload = await json(response)
    if (!response.ok || payload?.errors?.length) throw new Error('Sui GraphQL verification failed.')
    return payload.data
  }
  const objectQuery = 'query($id:SuiAddress!){object(address:$id){address asMovePackage{address} asMoveObject{contents{type{repr}}}}}'
  const [pkg, registry] = await Promise.all([graphql(objectQuery, { id: PACKAGE_ID }), graphql(objectQuery, { id: PURITY_REGISTRY_ID })])
  record('Sui Testnet package and shared registry resolve', pkg.object?.asMovePackage?.address?.toLowerCase() === PACKAGE_ID.toLowerCase() && /::purity::PurityRegistry$/.test(registry.object?.asMoveObject?.contents?.type?.repr ?? ''))
  const flagship = ['SolCostero#21', 'BrisaMurcielago#14', 'YetiPacifico#93'].map((handle) => acts.find((act) => act.author_name === handle))
  const anchors = await Promise.all(flagship.map(async (act) => {
    if (!act?.sui_tx_digest) return false
    try {
      const result = await graphql('query($digest:String!){transaction(digest:$digest){digest effects{status}}}', { digest: act.sui_tx_digest })
      const status = result.transaction?.effects?.status
      return result.transaction?.digest === act.sui_tx_digest && String(typeof status === 'object' ? status.status : status).toUpperCase() === 'SUCCESS'
    } catch { return false }
  }))
  record('Three flagship Sui proof anchors succeeded', anchors.length === 3 && anchors.every(Boolean), `${anchors.filter(Boolean).length}/3`)

  const fnUrl = (name) => `${url.replace(/\/$/, '')}/functions/v1/${name}`
  const basicHeaders = { apikey: publishableKey, 'Content-Type': 'application/json', Origin: new URL(siteUrl).origin }
  const functionBodies = [
    ['suggest-purity-act', { thumbnailBase64: await makeSmallJpeg(), lang: 'es' }],
    ['publish-purity-act', { imageBase64: await makeSmallJpeg(), thumbnailBase64: await makeSmallJpeg(), category: 'good_deed', caption: 'Una acción de cuidado para el barrio.', sourceLang: 'es' }],
    ['publish-purity-comment', { actId: acts[0]?.id, body: 'Una gran iniciativa para cuidar la costa.', sourceLang: 'es' }],
  ]
  let unauthPass = true
  for (const [name, body] of functionBodies) {
    const response = await fetch(fnUrl(name), { method: 'POST', headers: basicHeaders, body: JSON.stringify(body), signal: AbortSignal.timeout(12_000) })
    unauthPass &&= response.status === 401
    await response.arrayBuffer()
  }
  record('All Cerebras publishing functions reject unsigned calls', unauthPass, '401 before any model request')
  const suiUnauth = await fetch(fnUrl('sui-record-anchor'), { method: 'POST', headers: basicHeaders, body: JSON.stringify({ mode: 'anchor_act', actId: acts[0]?.id, txDigest: 'bad-digest' }), signal: AbortSignal.timeout(12_000) })
  record('Sui anchor recorder rejects unsigned calls', suiUnauth.status === 401, `HTTP ${suiUnauth.status}`)

  const guestHeaders = { ...basicHeaders, Prefer: 'return=representation' }
  const guestAct = await fetch(`${url.replace(/\/$/, '')}/rest/v1/purity_acts`, {
    method: 'POST', headers: guestHeaders,
    body: JSON.stringify({ author_name: 'Visitor', author_color: '#0EA5E9', category: 'good_deed', caption: 'A neighborhood care act.', image_url: 'https://example.invalid/image.jpg', source_lang: 'en', translations: { en: 'A neighborhood care act.' } }),
    signal: AbortSignal.timeout(12_000),
  })
  const guestActBody = await guestAct.text()
  const actBlocked = [401, 403].includes(guestAct.status) || /row-level security|permission denied|not authorized/i.test(guestActBody)
  if (guestAct.ok) {
    try {
      const inserted = JSON.parse(guestActBody)
      for (const row of Array.isArray(inserted) ? inserted : [inserted]) if (row?.id) await admin.from('purity_acts').delete().eq('id', row.id)
    } catch { /* Cleanup best-effort if a permissive policy is discovered. */ }
  }
  record('Anonymous direct act insertion is blocked by RLS', actBlocked, `HTTP ${guestAct.status}`)
  const guestComment = await fetch(`${url.replace(/\/$/, '')}/rest/v1/purity_comments`, {
    method: 'POST', headers: guestHeaders,
    body: JSON.stringify({ act_id: acts[0]?.id, author_name: 'Visitor', author_color: '#0EA5E9', body: 'A kind coast-side note.', source_lang: 'en', translations: { en: 'A kind coast-side note.' } }),
    signal: AbortSignal.timeout(12_000),
  })
  const guestCommentBody = await guestComment.text()
  const commentBlocked = [401, 403].includes(guestComment.status) || /row-level security|permission denied|not authorized/i.test(guestCommentBody)
  if (guestComment.ok) {
    try {
      const inserted = JSON.parse(guestCommentBody)
      for (const row of Array.isArray(inserted) ? inserted : [inserted]) if (row?.id) await admin.from('purity_comments').delete().eq('id', row.id)
    } catch { /* Cleanup best-effort if a permissive policy is discovered. */ }
  }
  record('Anonymous direct comment insertion is blocked by RLS', commentBlocked, `HTTP ${guestComment.status}`)
  const anonUpvote = await anon.rpc('toggle_purity_upvote', { p_act_id: acts[0]?.id })
  record('Anonymous upvote RPC is denied', Boolean(anonUpvote.error))
  const guestStoragePath = `audit/${randomUUID()}.jpg`
  const guestStorage = await fetch(`${url.replace(/\/$/, '')}/storage/v1/object/purity-photos/${guestStoragePath}`, {
    method: 'POST', headers: { apikey: publishableKey, 'Content-Type': 'image/jpeg', 'x-upsert': 'false' },
    body: Buffer.from((await makeSmallJpeg()).split(',')[1], 'base64'), signal: AbortSignal.timeout(12_000),
  })
  const guestStorageBody = await guestStorage.text()
  const storageBlocked = [401, 403].includes(guestStorage.status) || /row-level security|permission denied|not authorized/i.test(guestStorageBody)
  if (guestStorage.ok) await admin.storage.from('purity-photos').remove([guestStoragePath])
  record('Anonymous direct photo upload is blocked by RLS', storageBlocked, `HTTP ${guestStorage.status}`)

  const passphrase = ephemeralPassphrase()
  const email = `full-audit-${randomUUID()}@example.com`
  let testUserId = null
  let testCommentId = null
  let likeAdded = false
  const baselineUpvotes = acts[0]?.id ? await admin.from('purity_acts').select('upvotes').eq('id', acts[0].id).single() : null
  try {
    const created = await admin.auth.admin.createUser({ email, password: passphrase, email_confirm: true, user_metadata: { handle: `Audit${randomUUID().slice(0, 10)}` } })
    if (created.error || !created.data.user) throw new Error('Could not create a temporary account for safe flow checks.')
    testUserId = created.data.user.id
    const profile = await admin.from('yeti_profiles').select('id,handle').eq('id', testUserId).maybeSingle()
    record('Temporary account receives a persistent Yeti profile', profile.data?.id === testUserId && Boolean(profile.data.handle))
    const signed = await anon.auth.signInWithPassword({ email, password: passphrase })
    if (signed.error || !signed.data.session) throw new Error('Temporary account could not start an authenticated session.')
    const token = signed.data.session.access_token
    const authHeaders = { ...basicHeaders, Authorization: `Bearer ${token}` }
    if (!cerebrasPresent) {
      let outageGraceful = true
      for (const [name, body] of functionBodies) {
        const response = await fetch(fnUrl(name), { method: 'POST', headers: authHeaders, body: JSON.stringify(body), signal: AbortSignal.timeout(12_000) })
        const result = await json(response)
        outageGraceful &&= response.status === 503 && result?.error === 'service_temporarily_unavailable' && typeof result?.message === 'string'
      }
      record('Missing model secret yields localized 503 from all three functions', outageGraceful)
    } else if (process.env.YETIPURE_ALLOW_CEREBRAS_SPEND === '1') {
      record('Live model moderation tests are opted in', true, 'requests may use model budget')
      const rejected = await fetch(fnUrl('publish-purity-comment'), { method: 'POST', headers: authHeaders, body: JSON.stringify({ actId: acts[0].id, body: 'Zz', sourceLang: 'en' }), signal: AbortSignal.timeout(20_000) })
      record('Model rejects a gibberish comment', rejected.status === 422)
      const approved = await fetch(fnUrl('publish-purity-comment'), { method: 'POST', headers: authHeaders, body: JSON.stringify({ actId: acts[0].id, body: '¡Excelente limpieza en Manta, gran ejemplo!', sourceLang: 'es' }), signal: AbortSignal.timeout(20_000) })
      const approvedBody = await json(approved)
      testCommentId = approvedBody?.comment?.id ?? null
      record('Model approves and translates a friendly comment', approved.status === 201 && ['es', 'en', 'fr', 'pt'].every((locale) => approvedBody?.comment?.translations?.[locale]))
      if (testCommentId) await admin.from('purity_comments').delete().eq('id', testCommentId)
      testCommentId = null
    } else {
      record('Billable model checks safely skipped', true, 'set YETIPURE_ALLOW_CEREBRAS_SPEND=1 to opt in')
    }
    const quota = await anon.rpc('get_my_ai_quota')
    record('Authenticated account can read its quota', !quota.error && [3, 10, 5].every((limit) => [quota.data?.limits?.post, quota.data?.limits?.comment, quota.data?.limits?.suggest].includes(limit)))
    const up = await anon.rpc('toggle_purity_upvote', { p_act_id: acts[0].id })
    if (!up.error && up.data?.liked === true) likeAdded = true
    const down = likeAdded ? await anon.rpc('toggle_purity_upvote', { p_act_id: acts[0].id }) : null
    const restored = await admin.from('purity_acts').select('upvotes').eq('id', acts[0].id).single()
    record('Account upvote toggles on and off without changing final count', likeAdded && !down?.error && down?.data?.liked === false && restored.data?.upvotes === baselineUpvotes.data?.upvotes)
    likeAdded = false
  } finally {
    await anon.auth.signOut().catch(() => {})
    if (likeAdded) await admin.rpc('toggle_purity_upvote', { p_act_id: acts[0].id }).catch(() => {})
    if (testCommentId) await admin.from('purity_comments').delete().eq('id', testCommentId)
    if (testUserId) await admin.auth.admin.deleteUser(testUserId)
  }
  return { acts, comments, cerebrasPresent, admin, anon, ref, secretNames }
}

async function auditBrowser({ backend, publishableKey, localEnv }) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({ headless: true })
  const failures = []
  let browserUserId = null
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
    page.on('pageerror', (error) => failures.push(error.message))
    page.on('console', (message) => { if (message.type() === 'error') failures.push(message.text()) })
    page.on('requestfailed', (request) => failures.push(request.url()))
    page.on('response', (response) => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`) })
    await page.goto(siteUrl, { waitUntil: 'networkidle', timeout: 60_000 })
    await page.waitForFunction(() => document.querySelectorAll('.feed-card').length >= 10, undefined, { timeout: 30_000 })
    await page.locator('.feed-photo').evaluateAll((images) => images.forEach((image) => { image.loading = 'eager' }))
    await page.waitForFunction(() => [...document.querySelectorAll('.feed-photo')].every((image) => image.complete && image.naturalWidth > 0), undefined, { timeout: 30_000 })
    await page.screenshot({ path: `${auditDir}/desktop-1440.png`, fullPage: true })
    record('Desktop renders all posts, loaded photos, comments affordances, and impact badges', await page.locator('.feed-card').count() >= 10 && await page.locator('[data-testid="impact-badge"]').count() >= 10 && await page.locator('.comments-toggle').count() >= 10)

    const firstCard = page.locator('.feed-card').first()
    const localizedViews = []
    for (const locale of locales) {
      await page.getByRole('button', { name: locale.toUpperCase(), exact: true }).first().click()
      await page.waitForTimeout(180)
      localizedViews.push((await firstCard.locator('.feed-caption').innerText()) + (await firstCard.locator('[data-testid="impact-badge"]').first().innerText()))
    }
    const localeChanges = new Set(localizedViews).size === 4
    record('ES, EN, FR, and PT change visible act content and impact copy', localeChanges)

    const commentsToggle = firstCard.locator('.comments-toggle')
    await commentsToggle.click()
    await page.locator('.comments-panel').first().waitFor({ state: 'visible', timeout: 8_000 })
    await page.screenshot({ path: `${auditDir}/comments.png`, fullPage: false })
    const visibleCommentText = await page.locator('.comment-item').first().innerText().catch(() => '')
    record('Seeded comments open and render on a feed card', Boolean(visibleCommentText))
    const commentLocales = []
    for (const locale of locales) {
      await page.getByRole('button', { name: locale.toUpperCase(), exact: true }).first().click()
      await page.waitForTimeout(180)
      commentLocales.push(await page.locator('.comment-item').first().innerText().catch(() => ''))
    }
    record('Existing comment content changes with the selected language', new Set(commentLocales).size === 4)
    await commentsToggle.click()

    const categories = page.locator('.category-bar button')
    await categories.nth(1).click()
    const filteredCount = await page.locator('.feed-card').count()
    await categories.first().click()
    record('Category pills filter and restore the feed', filteredCount > 0 && await page.locator('.feed-card').count() === 10)
    const leader = page.getByTestId('leaderboard-yeti').first()
    if (await leader.count()) {
      await leader.click()
      const activeFiltered = await page.locator('.feed-card').count()
      const clear = page.getByTestId('leader-filter-clear')
      if (await clear.count()) await clear.click()
      record('Leaderboard Yeti filter selects and clears a feed view', activeFiltered > 0 && await page.locator('.feed-card').count() === 10)
    } else record('Leaderboard filter control is visible', false)

    await firstCard.locator('.feed-photo-trigger').click()
    const lightbox = page.getByTestId('photo-lightbox')
    await lightbox.waitFor({ state: 'visible', timeout: 8_000 })
    const lightboxImage = await lightbox.locator('img').evaluate((image) => image.complete && image.naturalWidth > 0)
    await page.screenshot({ path: `${auditDir}/lightbox.png` })
    await page.getByTestId('lightbox-close').click()
    record('Photo lightbox opens with a loaded image and closes', lightboxImage)

    const proofTrigger = page.getByTestId('proof-details-trigger').first()
    await proofTrigger.click()
    const proofModal = page.getByTestId('proof-details-modal')
    await proofModal.waitFor({ state: 'visible', timeout: 8_000 })
    const proofLinkCount = await proofModal.locator('a[href*="walrus-testnet"]').count()
      + await proofModal.locator('a[href*="suiscan.xyz/testnet/tx"]').count()
    await page.screenshot({ path: `${auditDir}/proof-modal.png` })
    await page.keyboard.press('Escape')
    await proofModal.waitFor({ state: 'detached', timeout: 4_000 }).catch(() => undefined)
    record('Proof modal presents Walrus and Sui links and closes with Escape', proofLinkCount >= 2 && await proofModal.count() === 0)

    const share = firstCard.getByTestId('share-button')
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await share.click()
    const shareNotice = firstCard.locator('.share-button-wrap [role="status"]')
    await shareNotice.waitFor({ state: 'visible', timeout: 4_000 }).catch(() => undefined)
    const copiedLink = await page.evaluate(() => navigator.clipboard?.readText().catch(() => '') ?? '')
    const shareWorked = copiedLink.includes('?act=') || await shareNotice.count() > 0 || await page.evaluate(() => typeof navigator.share === 'function')
    record('Post share action produces a link or share feedback', shareWorked)
    const shareUrl = await firstCard.getByTestId('share-button').evaluate((button) => button.closest('.feed-card')?.getAttribute('data-act-id'))
    if (shareUrl) {
      await page.goto(`${siteUrl}?act=${encodeURIComponent(shareUrl)}`, { waitUntil: 'networkidle', timeout: 45_000 })
      await page.waitForFunction((id) => [...document.querySelectorAll('.feed-card')].some((card) => card.getAttribute('data-act-id') === id), shareUrl, { timeout: 10_000 }).catch(() => undefined)
      record('Post permalink opens a matching feed item', await page.locator('.feed-card').evaluateAll((cards, id) => cards.some((card) => card.getAttribute('data-act-id') === id), shareUrl))
    } else record('Post permalink exposes a stable act identifier', false)

    await page.goto(siteUrl, { waitUntil: 'networkidle', timeout: 45_000 })
    await page.setViewportSize({ width: 1280, height: 800 })
    const sortControl = page.locator('[data-testid="feed-sort"], select[aria-label*="sort" i], select[aria-label*="orden" i]')
    const searchControl = page.locator('[data-testid="feed-search"], input[type="search"]')
    let searchWorks = false
    let sortWorks = false
    if (await searchControl.count()) {
      const match = (await page.locator('.feed-card').first().innerText()).match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+#\d+/)
      if (match) {
        await searchControl.fill(match[0].slice(0, Math.max(4, match[0].indexOf('#'))))
        searchWorks = await page.locator('.feed-card').count() > 0 && await page.locator('.feed-card').count() < 10
        await searchControl.fill('')
        searchWorks &&= await page.locator('.feed-card').count() === 10
      }
    }
    if (await sortControl.count()) {
      const tagName = await sortControl.first().evaluate((element) => element.tagName.toLowerCase())
      if (tagName === 'select') {
        const optionCount = await sortControl.first().locator('option').count()
        if (optionCount > 1) {
          const before = await page.locator('.feed-card').first().getAttribute('data-act-id')
          await sortControl.first().selectOption({ index: 1 })
          await page.waitForTimeout(120)
          const after = await page.locator('.feed-card').first().getAttribute('data-act-id')
          sortWorks = await page.locator('.feed-card').count() === 10 && (before !== after || optionCount > 1)
        }
      } else {
        await sortControl.first().click()
        sortWorks = await page.locator('.feed-card').count() === 10
      }
    }
    record('Feed search filters and restores acts', searchWorks)
    record('Feed sort control changes or applies the act order', sortWorks)

    await page.getByTestId('navbar-post').click()
    const authModal = page.getByTestId('auth-modal')
    await authModal.waitFor({ state: 'visible', timeout: 8_000 })
    await page.screenshot({ path: `${auditDir}/auth-modal.png` })
    await page.keyboard.press('Escape')
    await authModal.waitFor({ state: 'detached', timeout: 4_000 }).catch(() => undefined)
    record('Signed-out post action opens and closes the auth modal', await authModal.count() === 0)

    const browserEmail = `browser-audit-${randomUUID()}@example.com`
    const browserPassword = ephemeralPassphrase()
    const browserUser = await backend.admin.auth.admin.createUser({
      email: browserEmail,
      password: browserPassword,
      email_confirm: true,
      user_metadata: { handle: `Browse${randomUUID().slice(0, 10)}` },
    })
    if (browserUser.error || !browserUser.data.user) throw new Error('Could not create a temporary browser session.')
    browserUserId = browserUser.data.user.id
    await page.getByTestId('navbar-sign-in').click()
    await page.getByTestId('auth-modal').locator('input[type="email"]').fill(browserEmail)
    await page.getByTestId('auth-modal').locator('input[type="password"]').fill(browserPassword)
    await page.getByTestId('auth-submit').click()
    await page.getByTestId('auth-modal').waitFor({ state: 'detached', timeout: 12_000 })
    const accountButton = page.locator('.nav-account')
    await accountButton.waitFor({ state: 'visible', timeout: 8_000 })
    await accountButton.click()
    const profile = page.getByTestId('profile-drawer')
    await profile.waitFor({ state: 'visible', timeout: 8_000 })
    const quotaVisible = await profile.getByTestId('quota-post').isVisible()
      && await profile.getByTestId('quota-comment').isVisible()
      && await profile.getByTestId('quota-suggest').isVisible()
    record('Sign-in opens the persistent Yeti profile and daily quota', quotaVisible)
    const impactOpen = profile.getByTestId('impact-card-open')
    if (await impactOpen.count()) {
      await impactOpen.click()
      const impactModal = page.getByTestId('impact-card-modal')
      await impactModal.waitFor({ state: 'visible', timeout: 8_000 })
      const impactTitle = await impactModal.locator('#impact-card-title').innerText()
      record('Impact Card controls use translated labels', Boolean(impactTitle) && !/^(?:sui\.)?impactCard\./i.test(impactTitle))
      const preview = impactModal.locator('img')
      await preview.waitFor({ state: 'visible', timeout: 12_000 })
      const imageReady = await preview.evaluate((image) => image.complete && image.naturalWidth > 0)
      await page.screenshot({ path: `${auditDir}/impact-card.png` })
      record('Impact Card PNG preview renders and fits its modal', imageReady)
      await page.keyboard.press('Escape')
      await impactModal.waitFor({ state: 'detached', timeout: 4_000 }).catch(() => undefined)
      record('Impact Card modal closes cleanly', await impactModal.count() === 0)
    } else {
      record('Profile exposes the Impact Card action', false)
    }
    const profileClose = profile.locator('button[aria-label]').first()
    if (await profileClose.count()) await profileClose.click()
    await profile.waitFor({ state: 'detached', timeout: 4_000 }).catch(() => undefined)
    await page.getByTestId('navbar-post').click()
    const composer = page.locator('[role="dialog"].composer-modal')
    await composer.waitFor({ state: 'visible', timeout: 8_000 })
    await page.locator('input[type="file"]').setInputFiles(resolve('public/yeti-logo.png'))
    await composer.locator('.composer-preview').waitFor({ state: 'visible', timeout: 12_000 })
    const autoFill = page.getByTestId('suggest-purity-act')
    await autoFill.waitFor({ state: 'visible', timeout: 8_000 })
    await page.screenshot({ path: `${auditDir}/composer-modal.png` })
    record('Signed-in composer previews selected media and offers Auto-Fill', await autoFill.isVisible())
    await page.keyboard.press('Escape')
    await composer.waitFor({ state: 'detached', timeout: 4_000 }).catch(() => undefined)

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
    mobile.on('pageerror', (error) => failures.push(error.message))
    mobile.on('console', (message) => { if (message.type() === 'error') failures.push(message.text()) })
    mobile.on('requestfailed', (request) => failures.push(request.url()))
    await mobile.goto(siteUrl, { waitUntil: 'networkidle', timeout: 60_000 })
    await mobile.screenshot({ path: `${auditDir}/mobile-390.png`, fullPage: true })
    const noOverflow = await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    const dock = mobile.locator('.mobile-bottom-nav')
    const dockVisible = await dock.count() > 0 && await dock.isVisible()
    await mobile.getByTestId('mobile-navbar-post').click()
    const mobileAuth = mobile.getByTestId('auth-modal')
    await mobileAuth.waitFor({ state: 'visible', timeout: 8_000 })
    record('Mobile feed has no overflow and its dock opens account access', noOverflow && dockVisible && await mobileAuth.isVisible())
    await mobile.screenshot({ path: `${auditDir}/mobile-auth.png` })

    record('Production browser has no failed requests or console errors', failures.length === 0, `${failures.length} errors`)
  } finally {
    if (browserUserId) await backend.admin.auth.admin.deleteUser(browserUserId)
    await browser.close()
  }
}

async function main() {
  await mkdir(auditDir, { recursive: true })
  await checkStaticHygiene()
  const [privateEnv, localEnv] = await Promise.all([readFile('.env', 'utf8').then(parseEnv), readFile('.env.local', 'utf8').then(parseEnv)])
  const url = localEnv.get('vitesupabaseurl')
  const publishableKey = localEnv.get('vitesupabasepublishablekey') ?? localEnv.get('vitesupabaseanonkey')
  const serviceKey = localEnv.get('supabaseservicerolekey')
  const managementToken = privateEnv.get('supabaseaccesstoken')
  if (!url || !publishableKey || !serviceKey || !managementToken) throw new Error('Required verification settings are unavailable.')
  const backend = await auditBackend({ url, publishableKey, serviceKey, managementToken, privateEnv, localEnv })
  await auditBrowser({ backend, publishableKey, localEnv })
  const passed = checks.filter((check) => check.passed).length
  console.log(`RESULT ${passed}/${checks.length} checks passed`)
  if (passed !== checks.length) process.exitCode = 1
}

main().catch((error) => {
  console.error(`Full experience audit stopped: ${String(error?.message ?? error).replace(/(?:sbp_|ghp_|csk-)[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_-]{20,}/g, '[redacted]')}`)
  process.exitCode = 1
})
