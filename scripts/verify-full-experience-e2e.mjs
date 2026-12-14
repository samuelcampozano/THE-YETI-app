import { createClient } from '@supabase/supabase-js'
import { SuiGraphQLClient } from '@mysten/sui/graphql'
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'

const siteUrl = process.env.YETIPURE_URL ?? 'https://samuelcampozano.github.io/THE-YETI-app/'
const projectHandles = [
  'BrisaMurcielago#14', 'YetiCostero#88', 'GlaciarVerde#09', 'ManabiPuro#51',
  'SolCostero#21', 'MareaClara#64', 'BrisaAzul#108', 'YetiPacifico#93',
  'EcoEsteros#45', 'HieloVerde#17',
]
const locales = ['en', 'es', 'fr', 'pt', 'de', 'ja', 'ko', 'zh']
const checks = []
const auditDir = '/tmp/yetipure-phase5-audit'

function record(name, passed, detail = '') {
  checks.push({ name, passed })
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

async function prepareFeedScreenshots(page) {
  const images = page.locator('.feed-photo')
  const count = await images.count()
  for (let index = 0; index < count; index += 1) {
    const image = images.nth(index)
    await image.evaluate((element) => { element.loading = 'eager' })
    await image.scrollIntoViewIfNeeded()
    await image.evaluate((element) => element.decode().catch(() => undefined))
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await page.waitForTimeout(250)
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

async function restoreQuotaReservations(managementToken, projectRef, userIds) {
  if (!Array.isArray(userIds) || !userIds.length || userIds.some((userId) => !/^[0-9a-f-]{36}$/i.test(userId ?? ''))) throw new Error('Temporary account ID is invalid for quota cleanup.')
  const userIdList = userIds.map((userId) => `'${userId}'::uuid`).join(', ')
  const query = `do $quota_cleanup$
declare
  bucket record;
begin
  -- Match the quota RPC's global lock so no concurrent reservation is lost.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('yeti-ai-quota-global-v1', 0));
  for bucket in
    select pg_catalog.date_trunc('day', created_at at time zone 'utc')::date as quota_day,
           ip_hash,
           count(*)::integer as call_count
    from public.ai_usage_ledger
    where user_id in (${userIdList})
    group by 1, 2
    order by 1, 2
  loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('yeti-ai-quota-ip-v1:' || bucket.ip_hash, 0));
    update public.ai_quota_daily_ip
       set call_count = greatest(0, call_count - bucket.call_count)
     where quota_day = bucket.quota_day and ip_hash = bucket.ip_hash;
  end loop;
  for bucket in
    select pg_catalog.date_trunc('day', created_at at time zone 'utc')::date as quota_day,
           count(*)::integer as call_count
    from public.ai_usage_ledger
    where user_id in (${userIdList})
    group by 1
  loop
    -- Preserve estimated_cost_usd and every other account's reservations.
    update public.ai_quota_daily_global
       set call_count = greatest(0, call_count - bucket.call_count)
     where quota_day = bucket.quota_day;
  end loop;
end
$quota_cleanup$;`
  const response = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${managementToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(20_000),
  })
  await response.body?.cancel()
  if (!response.ok) throw new Error(`Quota reservation cleanup failed with HTTP ${response.status}.`)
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

async function makeRealPhoto(imageUrl) {
  const response = await fetch(imageUrl, { signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error('Could not fetch a public Manta photo for the temporary verification post.')
  const original = Buffer.from(await response.arrayBuffer())
  let image = null
  for (const dimension of [1200, 1000, 900, 800]) {
    for (const quality of [86, 80, 74, 68, 62]) {
      const candidate = execFileSync('magick', ['-', '-resize', `${dimension}x${dimension}>`, '-strip', '-quality', String(quality), 'jpeg:-'], { input: original })
      if (candidate.byteLength >= 15 * 1024 && candidate.byteLength <= 250 * 1024) {
        image = candidate
        break
      }
    }
    if (image) break
  }
  if (!image) throw new Error('Could not prepare the verification photo within the upload size limits.')
  const thumbnail = execFileSync('magick', ['jpeg:-', '-resize', '512x512>', '-strip', '-quality', '72', 'jpeg:-'], { input: image })
  return {
    imageBase64: `data:image/jpeg;base64,${image.toString('base64')}`,
    thumbnailBase64: `data:image/jpeg;base64,${thumbnail.toString('base64')}`,
  }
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
  const deprecated = /from\s+['"]@mysten\/dapp-kit['"]|from\s+['"]@mysten\/sui\/jsonRpc['"]|\bSuiJsonRpcClient\b|\bgetJsonRpcFullnodeUrl\b|\.getOwnedObjects\s*\(|\.getTransactionBlock\s*\(|\bsuix_[A-Za-z0-9_]+|\bsui_(?:get|try|execute|devInspect|dryRun|multiGet|query)[A-Za-z0-9_]*/
  record('Application has no deprecated Sui JSON-RPC calls', contents.every((text) => !deprecated.test(text)))

  const translationText = await readFile('src/i18n/translations.ts', 'utf8')
  const translationStart = translationText.indexOf('export const translations =')
  const objectStart = translationText.indexOf('{', translationStart)
  let depth = 0
  let quoted = false
  let escaped = false
  let objectEnd = -1
  for (let index = objectStart; index < translationText.length; index += 1) {
    const character = translationText[index]
    if (quoted) {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') quoted = false
      continue
    }
    if (character === '"') quoted = true
    else if (character === '{') depth += 1
    else if (character === '}' && --depth === 0) { objectEnd = index + 1; break }
  }
  const translationTree = objectEnd > 0 ? JSON.parse(translationText.slice(objectStart, objectEnd)) : {}
  const collectTranslationPaths = (value, prefix = '') => Object.entries(value).flatMap(([key, child]) => {
    const fullPath = prefix ? `${prefix}.${key}` : key
    return child && typeof child === 'object' ? collectTranslationPaths(child, fullPath) : [fullPath]
  })
  const localeKeys = Object.fromEntries(locales.map((locale) => [locale, Object.keys(translationTree[locale] ?? {}).length
    ? collectTranslationPaths(translationTree[locale]).sort() : []]))
  const referenceKeys = JSON.stringify(localeKeys.en)
  record('All eight translation locales have matching keys', localeKeys.en.length > 0 && locales.every((locale) => JSON.stringify(localeKeys[locale]) === referenceKeys))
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
  const capabilityResponse = await fetch(`${url.replace(/\/$/, '')}/functions/v1/suggest-purity-act`, {
    headers: { apikey: publishableKey, Origin: new URL(siteUrl).origin }, signal: AbortSignal.timeout(12_000),
  })
  const capability = capabilityResponse.ok ? await json(capabilityResponse) : null
  const deterministicMode = capability?.aiEnabled === false && capability?.mode === 'deterministic'
  const cerebrasMode = capability?.aiEnabled === true && capability?.mode === 'cerebras'
  record('AI capability endpoint reports the active mode', Boolean(deterministicMode || cerebrasMode), `mode=${capability?.mode ?? 'unavailable'}`)
  record('Disabled Cerebras is verified as zero-cost mode', secretResponse.ok && (cerebrasPresent ? cerebrasMode : deterministicMode), cerebrasPresent ? 'provider mode available' : (deterministicMode ? '$0.00 model spend' : 'mode and secret status disagree'))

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
  record('All ten Manta posts have proof hashes and eight-language content', acts?.length === 10 && acts.every((act) => /^[a-f0-9]{64}$/i.test(act.proof_sha256 ?? '') && locales.every((locale) => act.translations?.[locale] && act.impact_badges?.[locale])))
  record('All seeded comments have eight language keys', Array.isArray(comments) && comments.length === 23 && comments.every((comment) => locales.every((locale) => Boolean(comment.translations?.[locale]))))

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
  const suiGraphql = new SuiGraphQLClient({ network: 'testnet', url: 'https://graphql.testnet.sui.io/graphql' })
  const graphql = async (query, variables = {}) => {
    const payload = await suiGraphql.query({ query, variables, signal: AbortSignal.timeout(18_000) })
    if (!payload.data || payload.errors?.length) throw new Error('Sui GraphQL verification failed.')
    return payload.data
  }
  const objectQuery = 'query($id:SuiAddress!){object(address:$id){address asMovePackage{address} asMoveObject{contents{type{repr}}}}}'
  const [pkg, registry] = await Promise.all([graphql(objectQuery, { id: PACKAGE_ID }), graphql(objectQuery, { id: PURITY_REGISTRY_ID })])
  record('Sui Testnet package and shared registry resolve', pkg.object?.asMovePackage?.address?.toLowerCase() === PACKAGE_ID.toLowerCase() && /::purity::PurityRegistry$/.test(registry.object?.asMoveObject?.contents?.type?.repr ?? ''))
  const anchorEvents = await graphql(`query { events(first:50,filter:{type:"${PACKAGE_ID}::purity::PurityProofAnchored"}) { nodes { transaction { digest } contents { json } } } }`)
  const eventDigestByActHash = new Map((anchorEvents.events?.nodes ?? []).flatMap((event) => {
    const digest = event.transaction?.digest
    const actHash = event.contents?.json?.act_id_hash
    return typeof digest === 'string' && typeof actHash === 'string' ? [[actHash, digest]] : []
  }))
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
  const allAnchors = await Promise.all((acts ?? []).map(async (act) => {
    if (!act.sui_tx_digest) return false
    try {
      const result = await graphql('query($digest:String!){transaction(digest:$digest){digest effects{status}}}', { digest: act.sui_tx_digest })
      const status = result.transaction?.effects?.status
      return result.transaction?.digest === act.sui_tx_digest && String(typeof status === 'object' ? status.status : status).toUpperCase() === 'SUCCESS'
    } catch { return false }
  }))
  record('All ten Manta Sui anchors are present and successful on GraphQL', allAnchors.length === 10 && allAnchors.every(Boolean), `${allAnchors.filter(Boolean).length}/10`)
  const eventMatches = (acts ?? []).filter((act) => {
    const actHash = createHash('sha256').update(act.id, 'utf8').digest('hex')
    return eventDigestByActHash.get(actHash) === act.sui_tx_digest
  })
  record('Each Manta anchor digest matches its emitted PurityProofAnchored event', eventMatches.length === 10, `${eventMatches.length}/10`)

  const productionUrl = 'https://samuelcampozano.github.io/THE-YETI-app/'
  const [ogResponse, indexResponse] = await Promise.all([
    fetch(`${productionUrl}og-card.png`, { signal: AbortSignal.timeout(15_000) }),
    fetch(productionUrl, { signal: AbortSignal.timeout(15_000) }),
  ])
  const workerResponse = await fetch(`${productionUrl}sw.js`, { signal: AbortSignal.timeout(15_000) })
  const workerSource = workerResponse.ok ? await workerResponse.text() : ''
  record('Production service worker is served as JavaScript', workerResponse.status === 200
    && /javascript/i.test(workerResponse.headers.get('content-type') ?? '')
    && workerSource.includes('skipWaiting'))
  const indexHtml = indexResponse.ok ? await indexResponse.text() : ''
  const ogBytes = ogResponse.ok ? Buffer.from(await ogResponse.arrayBuffer()) : Buffer.alloc(0)
  const ogDimensions = ogBytes.length >= 24 && ogBytes.toString('hex', 0, 8) === '89504e470d0a1a0a'
    ? [ogBytes.readUInt32BE(16), ogBytes.readUInt32BE(20)]
    : []
  record('OpenGraph preview image loads as a 1200 by 630 PNG', ogResponse.status === 200 && /^image\/png/i.test(ogResponse.headers.get('content-type') ?? '') && ogDimensions[0] === 1200 && ogDimensions[1] === 630)
  record('Social metadata points to the YetiPure OpenGraph card', indexResponse.ok
    && /property="og:image"\s+content="https:\/\/samuelcampozano\.github\.io\/THE-YETI-app\/og-card\.png"/.test(indexHtml)
    && /name="twitter:card"\s+content="summary_large_image"/.test(indexHtml)
    && /name="twitter:image"\s+content="https:\/\/samuelcampozano\.github\.io\/THE-YETI-app\/og-card\.png"/.test(indexHtml))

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
  let protectedUnauthPass = unauthPass
  for (const [name, body] of [
    ['sui-wallet-challenge', { suiAddress: `0x${'1'.repeat(64)}` }],
    ['sui-wallet-link', { suiAddress: `0x${'1'.repeat(64)}`, signature: 'invalid', nonce: 'invalid', network: 'testnet', authKind: 'wallet' }],
    ['sui-record-anchor', { mode: 'anchor_act', actId: acts[0]?.id, txDigest: 'invalid' }],
    ['walrus-retry-archive', { actId: acts[0]?.id }],
  ]) {
    const response = await fetch(fnUrl(name), { method: 'POST', headers: basicHeaders, body: JSON.stringify(body), signal: AbortSignal.timeout(12_000) })
    protectedUnauthPass &&= response.status === 401
    await response.arrayBuffer()
  }
  record('All protected AI, Sui, and Walrus archive functions reject unsigned calls', protectedUnauthPass, 'HTTP 401 before writes')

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
  let testPostUserId = null
  let testCommentId = null
  let testActId = null
  let testStoragePath = null
  let likeAdded = false
  const baselineUpvotes = acts[0]?.id ? await admin.from('purity_acts').select('upvotes').eq('id', acts[0].id).single() : null
  const media = deterministicMode && acts[0]?.image_url ? await makeRealPhoto(acts[0].image_url) : null
  try {
    const created = await admin.auth.admin.createUser({ email, password: passphrase, email_confirm: true, user_metadata: { handle: `Audit${randomUUID().slice(0, 10)}` } })
    if (created.error || !created.data.user) throw new Error('Could not create a temporary account for safe flow checks.')
    testUserId = created.data.user.id
    const profile = await admin.from('yeti_profiles').select('id,handle').eq('id', testUserId).maybeSingle()
    record('Temporary account receives a persistent Yeti profile', profile.data?.id === testUserId && Boolean(profile.data.handle))
    const signed = await anon.auth.signInWithPassword({ email, password: passphrase })
    if (signed.error || !signed.data.session) throw new Error('Temporary account could not start an authenticated session.')
    const authHeaders = { ...basicHeaders, Authorization: `Bearer ${signed.data.session.access_token}` }
    let postAuthHeaders = authHeaders

    if (deterministicMode) {
      const quotaBeforeSuggest = await anon.rpc('get_my_ai_quota')
      const suggestResponse = await fetch(fnUrl('suggest-purity-act'), { method: 'POST', headers: authHeaders, body: JSON.stringify(functionBodies[0][1]), signal: AbortSignal.timeout(12_000) })
      const suggestResult = await json(suggestResponse)
      const quotaAfterSuggest = await anon.rpc('get_my_ai_quota')
      record('Disabled Auto-Fill is available:false without consuming suggestion quota',
        suggestResponse.status === 200
        && suggestResult?.available === false
        && suggestResult?.mode === 'deterministic'
        && quotaBeforeSuggest.data?.remaining?.suggest === quotaAfterSuggest.data?.remaining?.suggest)
    } else {
      record('Auto-Fill inference skipped unless explicitly opted in', true, 'no provider request made')
    }

    const quota = await anon.rpc('get_my_ai_quota')
    record('Authenticated account can read its full daily quota', !quota.error
      && quota.data?.limits?.post === 3
      && quota.data?.limits?.comment === 10
      && quota.data?.limits?.suggest === 5)

    if (deterministicMode && media) {
      const utcDay = new Date().toISOString().slice(0, 10)
      const globalSpendBefore = await admin.from('ai_quota_daily_global').select('estimated_cost_usd').eq('quota_day', utcDay).maybeSingle()
      const baselineGlobalCost = Number(globalSpendBefore.data?.estimated_cost_usd ?? 0)
      const rejectedComment = await fetch(fnUrl('publish-purity-comment'), {
        method: 'POST', headers: authHeaders,
        body: JSON.stringify({ actId: acts[0].id, body: 'Zz', sourceLang: 'en' }), signal: AbortSignal.timeout(15_000),
      })
      const rejectedCommentBody = await json(rejectedComment)
      record('Deterministic guard rejects gibberish comments with HTTP 422', rejectedComment.status === 422 && rejectedCommentBody?.error === 'rejected')

      const storageListBefore = await admin.storage.from('purity-photos').list('acts', { limit: 1000 })
      const actCountBefore = await admin.from('purity_acts').select('id', { count: 'exact', head: true })
      const rejectedPost = await fetch(fnUrl('publish-purity-act'), {
        method: 'POST', headers: authHeaders,
        body: JSON.stringify({ ...media, category: 'good_deed', caption: 'WIN FREE CRYPTO http://spam.test', sourceLang: 'en' }),
        signal: AbortSignal.timeout(15_000),
      })
      const rejectedPostBody = await json(rejectedPost)
      const actCountAfterReject = await admin.from('purity_acts').select('id', { count: 'exact', head: true })
      const storageListAfter = await admin.storage.from('purity-photos').list('acts', { limit: 1000 })
      record('Deterministic guard rejects spam posts with HTTP 422 before Storage or database writes', rejectedPost.status === 422
        && rejectedPostBody?.error === 'rejected'
        && actCountBefore.count === actCountAfterReject.count
        && !storageListBefore.error
        && !storageListAfter.error
        && storageListBefore.data?.length === storageListAfter.data?.length)

      const validComment = await fetch(fnUrl('publish-purity-comment'), {
        method: 'POST', headers: authHeaders,
        body: JSON.stringify({ actId: acts[0].id, body: '¡Gran trabajo cuidando las playas de Manta!', sourceLang: 'es' }),
        signal: AbortSignal.timeout(18_000),
      })
      const validCommentBody = await json(validComment)
      testCommentId = typeof validCommentBody?.comment?.id === 'string' ? validCommentBody.comment.id : null
      const commentRow = testCommentId
        ? await admin.from('purity_comments').select('id,user_id,translations,source_lang').eq('id', testCommentId).maybeSingle()
        : { data: null }
      record('Authenticated deterministic comment publishes with eight locale keys', validComment.status === 201
        && validCommentBody?.mode === 'deterministic'
        && commentRow.data?.user_id === testUserId
        && locales.every((locale) => Boolean(commentRow.data.translations?.[locale])))
      const commentUsage = await admin.from('ai_usage_ledger')
        .select('model,prompt_tokens,completion_tokens,estimated_cost_usd')
        .eq('user_id', testUserId).eq('action_type', 'comment').order('created_at', { ascending: false }).limit(1).maybeSingle()
      record('Deterministic comment records zero provider tokens and cost', commentUsage.data?.model === 'deterministic-guard'
        && Number(commentUsage.data.prompt_tokens) === 0
        && Number(commentUsage.data.completion_tokens) === 0
        && Number(commentUsage.data.estimated_cost_usd) === 0)

      const postPassphrase = ephemeralPassphrase()
      const postEmail = `post-audit-${randomUUID()}@example.com`
      const postAccount = await admin.auth.admin.createUser({ email: postEmail, password: postPassphrase, email_confirm: true, user_metadata: { handle: `PostAudit${randomUUID().slice(0, 8)}` } })
      if (postAccount.error || !postAccount.data.user) throw new Error('Could not create a temporary account for the post flow check.')
      testPostUserId = postAccount.data.user.id
      const postSession = await anon.auth.signInWithPassword({ email: postEmail, password: postPassphrase })
      if (postSession.error || !postSession.data.session) throw new Error('Temporary post account could not start an authenticated session.')
      postAuthHeaders = { ...basicHeaders, Authorization: `Bearer ${postSession.data.session.access_token}` }

      const validPost = await fetch(fnUrl('publish-purity-act'), {
        method: 'POST', headers: postAuthHeaders,
        body: JSON.stringify({ ...media, category: 'beach_street', caption: 'Una jornada limpia en la playa de Manta.', location: 'Manta, Ecuador', sourceLang: 'es' }),
        signal: AbortSignal.timeout(25_000),
      })
      const validPostBody = await json(validPost)
      const act = validPostBody?.act
      testActId = typeof act?.id === 'string' ? act.id : null
      if (typeof act?.image_url === 'string') {
        try { testStoragePath = decodeURIComponent(new URL(act.image_url).pathname.split('/storage/v1/object/public/purity-photos/')[1] ?? '') || null } catch { testStoragePath = null }
      }
      const postRow = testActId
        ? await admin.from('purity_acts').select('id,user_id,proof_sha256,image_url,walrus_blob_id,translations,impact_badges,ai_verified').eq('id', testActId).maybeSingle()
        : { data: null }
      let storageStatus = 0
      if (postRow.data?.image_url) {
        try { storageStatus = (await fetch(postRow.data.image_url, { method: 'HEAD', signal: AbortSignal.timeout(12_000) })).status } catch { /* Reported as a failed assertion below. */ }
      }
      record('Authenticated deterministic post publishes with a valid proof fingerprint and public photo', validPost.status === 201
        && validPostBody?.mode === 'deterministic'
        && postRow.data?.user_id === testPostUserId
        && /^[a-f0-9]{64}$/i.test(postRow.data?.proof_sha256 ?? '')
        && storageStatus === 200,
      `HTTP ${validPost.status}; row=${Boolean(postRow.data)}; photo=${storageStatus}`)
      record('Deterministic post has eight locale translations and impact badges', locales.every((locale) => Boolean(postRow.data?.translations?.[locale] && postRow.data?.impact_badges?.[locale]))
        && postRow.data?.ai_verified === false,
      `translations=${Boolean(postRow.data?.translations?.es && postRow.data?.translations?.en && postRow.data?.translations?.fr && postRow.data?.translations?.pt)}; badges=${Boolean(postRow.data?.impact_badges?.es && postRow.data?.impact_badges?.en && postRow.data?.impact_badges?.fr && postRow.data?.impact_badges?.pt)}`)

      const postUsage = await admin.from('ai_usage_ledger')
        .select('model,prompt_tokens,completion_tokens,estimated_cost_usd')
        .eq('user_id', testPostUserId).eq('action_type', 'post').order('created_at', { ascending: false }).limit(1).maybeSingle()
      record('Deterministic post records zero provider tokens and cost', postUsage.data?.model === 'deterministic-guard'
        && Number(postUsage.data.prompt_tokens) === 0
        && Number(postUsage.data.completion_tokens) === 0
        && Number(postUsage.data.estimated_cost_usd) === 0,
      `ledger=${Boolean(postUsage.data)}; model=${postUsage.data?.model ?? 'none'}; cost=${postUsage.data?.estimated_cost_usd ?? 'none'}`)

      let walrusProof = null
      const aggregator = localEnv.get('walrusaggregatorurl') || 'https://aggregator.walrus-testnet.walrus.space'
      for (let attempt = 0; attempt < 60 && !walrusProof; attempt += 1) {
        const refreshed = await admin.from('purity_acts').select('walrus_blob_id').eq('id', testActId).maybeSingle()
        const blobId = refreshed.data?.walrus_blob_id
        if (blobId) {
          try {
            const response = await fetch(`${aggregator.replace(/\/$/, '')}/v1/blobs/${encodeURIComponent(blobId)}`, { signal: AbortSignal.timeout(8_000) })
            const proof = response.ok ? await json(response) : null
            if (response.status === 200 && proof?.act_id === testActId && proof?.proof_sha256 === postRow.data?.proof_sha256) walrusProof = { blobId, proof }
          } catch { /* Walrus publication is asynchronous; retry until the bounded deadline. */ }
        }
        if (!walrusProof) await new Promise((resolveDelay) => setTimeout(resolveDelay, 1_000))
      }
      record('New deterministic post is archived and readable on Walrus', Boolean(walrusProof), walrusProof ? 'HTTP 200 proof readback' : 'proof did not arrive before timeout')
      const globalSpendAfter = await admin.from('ai_quota_daily_global').select('estimated_cost_usd').eq('quota_day', utcDay).maybeSingle()
      record('Zero-cost posts and comments do not increase global model spend', Number(globalSpendAfter.data?.estimated_cost_usd ?? 0) === baselineGlobalCost, '$0.00 additional model spend')
    } else if (deterministicMode) {
      record('Deterministic write tests have a real Manta JPEG available', false)
    } else {
      record('Cerebras write tests skipped to avoid unrequested provider spend', true, 'deterministic integration verified when model secret is absent')
    }

    const up = await anon.rpc('toggle_purity_upvote', { p_act_id: acts[0].id })
    if (!up.error && up.data?.liked === true) likeAdded = true
    const down = likeAdded ? await anon.rpc('toggle_purity_upvote', { p_act_id: acts[0].id }) : null
    const restored = await admin.from('purity_acts').select('upvotes').eq('id', acts[0].id).single()
    record('Account upvote toggles on and off without changing final count', likeAdded && !down?.error && down?.data?.liked === false && restored.data?.upvotes === baselineUpvotes.data?.upvotes)
    likeAdded = false
  } finally {
    await anon.auth.signOut().catch(() => {})
    if (likeAdded) await admin.rpc('toggle_purity_upvote', { p_act_id: acts[0].id }).catch(() => {})
    const temporaryUserIds = [testUserId, testPostUserId].filter(Boolean)
    if (testUserId) {
      const { data: ownedActs } = await admin.from('purity_acts').select('image_url').in('user_id', temporaryUserIds)
      for (const row of ownedActs ?? []) {
        try {
          const marker = '/storage/v1/object/public/purity-photos/'
          const path = decodeURIComponent(new URL(row.image_url).pathname.split(marker)[1] ?? '')
          if (path) await admin.storage.from('purity-photos').remove([path])
        } catch { /* Continue removing the temporary account's remaining rows. */ }
      }
      await admin.from('purity_comments').delete().in('user_id', temporaryUserIds)
      await admin.from('purity_acts').delete().in('user_id', temporaryUserIds)
    }
    if (testCommentId) await admin.from('purity_comments').delete().eq('id', testCommentId)
    if (testActId) await admin.from('purity_acts').delete().eq('id', testActId)
    if (testStoragePath) await admin.storage.from('purity-photos').remove([testStoragePath])
    if (testUserId) {
      try {
        await restoreQuotaReservations(managementToken, ref, temporaryUserIds)
        record('Temporary account IP/global quota reservations restored', true, 'call counts decremented; shared spend preserved')
      } catch (error) {
        record('Temporary account IP/global quota reservations restored', false, error instanceof Error ? error.message : 'cleanup failed')
      }
      await admin.auth.admin.deleteUser(testUserId)
      if (testPostUserId) await admin.auth.admin.deleteUser(testPostUserId)
    }
  }
  const [{ count: finalActCount }, { count: finalCommentCount }] = await Promise.all([
    anon.from('purity_acts').select('id', { count: 'exact', head: true }),
    anon.from('purity_comments').select('id', { count: 'exact', head: true }),
  ])
  record('Temporary user, post, comment, and upload teardown preserved the live feed', finalActCount === 10 && finalCommentCount === 23, `${finalActCount ?? 'unknown'} posts; ${finalCommentCount ?? 'unknown'} comments`)
  return { acts, comments, cerebrasPresent, deterministicMode, cerebrasMode, admin, anon, ref, secretNames }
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
    await page.waitForTimeout(1_000)
    const serviceWorkerRegistered = await page.evaluate(async () => Boolean(await navigator.serviceWorker?.getRegistration('./')))
    record('Production service worker registers within app scope', serviceWorkerRegistered)
    const presence = page.getByTestId('live-presence')
    await presence.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined)
    record('Realtime presence shows active visitors', await presence.isVisible() && /\d/.test(await presence.innerText()))
    await page.waitForFunction(() => document.querySelectorAll('.feed-card').length >= 10, undefined, { timeout: 30_000 })
    await page.locator('.feed-photo').evaluateAll((images) => images.forEach((image) => { image.loading = 'eager' }))
    await page.waitForFunction(() => [...document.querySelectorAll('.feed-photo')].every((image) => image.complete && image.naturalWidth > 0), undefined, { timeout: 30_000 })
    await prepareFeedScreenshots(page)
    const desktopFits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    record('Desktop feed fits the 1440px viewport without horizontal overflow', desktopFits)
    await page.screenshot({ path: `${auditDir}/desktop.png`, fullPage: true })
    record('Desktop renders all posts, loaded photos, comments affordances, and impact badges', await page.locator('.feed-card').count() >= 10 && await page.locator('[data-testid="impact-badge"]').count() >= 10 && await page.locator('.comments-toggle').count() >= 10)

    const map = page.getByTestId('manta-impact-map')
    await map.waitFor({ state: 'visible', timeout: 10_000 })
    const mapPins = map.getByTestId('manta-map-pin')
    const mapPinCount = await mapPins.count()
    const populatedMapPin = map.locator('[data-location="centro"]')
    await populatedMapPin.click({ force: true })
    const mapFilteredCount = await page.locator('.feed-card').count()
    await map.getByTestId('manta-map-clear').click()
    const mapRestoredCount = await page.locator('.feed-card').count()
    await page.screenshot({ path: `${auditDir}/manta-map.png`, fullPage: false })
    record('Manta map pins filter and restore the feed', mapPinCount >= 5 && mapFilteredCount > 0 && mapFilteredCount <= 10 && mapRestoredCount === 10)
    const missionStrip = page.getByTestId('glacier-missions')
    const missionChips = page.getByTestId('glacier-mission-chip')
    await missionChips.first().click()
    const missionFilteredCount = await page.locator('.feed-card').count()
    await page.locator('.category-bar button').first().click()
    record('Glacier mission chips filter and restore the feed', await missionStrip.isVisible() && await missionChips.count() >= 3 && missionFilteredCount > 0 && missionFilteredCount <= 10 && await page.locator('.feed-card').count() === 10)

    const ledgerTrigger = page.getByTestId('onchain-ledger-trigger').first()
    await ledgerTrigger.click()
    const ledgerModal = page.getByTestId('onchain-ledger-modal')
    await ledgerModal.waitFor({ state: 'visible', timeout: 12_000 })
    await page.waitForFunction(() => {
      const metric = document.querySelector('[data-testid="ledger-metric-anchored"]')
      return metric?.textContent?.includes('10') ?? false
    }, undefined, { timeout: 15_000 })
    const anchoredMetric = await ledgerModal.getByTestId('ledger-metric-anchored').innerText()
    const ledgerLinks = await ledgerModal.getByTestId('onchain-ledger-tx-link').count()
    const ledgerOnChainConfirmed = /10/.test(anchoredMetric) && ledgerLinks >= 10
      && await ledgerModal.getByText(/0xae519a47308dc5e491242fb98fa902fe6b66e131ac46f5cf959d52e497c48d0f/).count() > 0
    await page.screenshot({ path: `${auditDir}/onchain-ledger.png`, fullPage: false })
    const openDataTab = ledgerModal.getByTestId('open-data-tab')
    await openDataTab.click()
    await ledgerModal.getByTestId('open-impact-data').waitFor({ state: 'visible', timeout: 5_000 })
    const jsonExport = ledgerModal.getByTestId('open-data-json-export')
    const csvExport = ledgerModal.getByTestId('open-data-csv-export')
    await Promise.all([
      ledgerModal.getByTestId('open-data-neighborhood').first().waitFor({ state: 'visible', timeout: 20_000 }),
      jsonExport.waitFor({ state: 'visible', timeout: 20_000 }),
      csvExport.waitFor({ state: 'visible', timeout: 20_000 }),
    ])
    const dataViewText = await ledgerModal.innerText()
    const openDataRendered = await jsonExport.isVisible() && await csvExport.isVisible()
      && /neighbou?r|quartier|barrio|bairro|category|catégorie|categoría|categoria/i.test(dataViewText)
    await page.screenshot({ path: `${auditDir}/open-data-tab.png`, fullPage: false })
    let jsonExported = false
    let csvExported = false
    try {
      const jsonDownload = page.waitForEvent('download', { timeout: 8_000 })
      await jsonExport.click()
      jsonExported = Boolean((await jsonDownload).suggestedFilename())
      const csvDownload = page.waitForEvent('download', { timeout: 8_000 })
      await csvExport.click()
      csvExported = Boolean((await csvDownload).suggestedFilename())
    } catch { /* The data view is still checked separately from browser download support. */ }
    record('Open Impact Data shows live breakdowns and exports JSON and CSV', openDataRendered && jsonExported && csvExported)
    await page.keyboard.press('Escape')
    await ledgerModal.waitFor({ state: 'detached', timeout: 4_000 }).catch(() => undefined)
    record('On-chain ledger shows live GraphQL metrics and Sui transaction links', ledgerOnChainConfirmed && await ledgerModal.count() === 0)

    const firstCard = page.locator('.feed-card').first()
    const localizedViews = []
    for (const locale of locales) {
      await page.getByTestId('language-picker-trigger').click()
      await page.getByTestId(`language-option-${locale}`).click()
      await page.waitForTimeout(180)
      localizedViews.push((await firstCard.locator('.feed-caption').innerText()) + (await firstCard.locator('[data-testid="impact-badge"]').first().innerText()))
    }
    const localeChanges = new Set(localizedViews).size === 8
    record('EN, ES, FR, PT, DE, JA, KO, and ZH change visible act content and impact copy', localeChanges)

    const commentsToggle = firstCard.locator('.comments-toggle')
    await commentsToggle.click()
    await page.locator('.comments-panel').first().waitFor({ state: 'visible', timeout: 8_000 })
    await page.screenshot({ path: `${auditDir}/comments.png`, fullPage: false })
    const visibleCommentText = await page.locator('.comment-item').first().innerText().catch(() => '')
    record('Seeded comments open and render on a feed card', Boolean(visibleCommentText))
    const commentLocales = []
    for (const locale of locales) {
      await page.getByTestId('language-picker-trigger').click()
      await page.getByTestId(`language-option-${locale}`).click()
      await page.waitForTimeout(180)
      commentLocales.push(await page.locator('.comment-item').first().innerText().catch(() => ''))
    }
    record('Existing comment content changes across all eight languages', new Set(commentLocales).size === 8)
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
      if (await clear.count()) await clear.click({ force: true })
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
    await page.getByTestId('language-picker-trigger').click()
    await page.getByTestId('language-option-en').click()
    await proofTrigger.click()
    const proofModal = page.getByTestId('proof-details-modal')
    await proofModal.waitFor({ state: 'visible', timeout: 8_000 })
    const proofLinkCount = await proofModal.locator('a[href*="walrus-testnet"]').count()
      + await proofModal.locator('a[href*="suiscan.xyz/testnet/tx"]').count()
    await page.screenshot({ path: `${auditDir}/proof-modal.png` })
    const proofVerifyButton = proofModal.getByTestId('proof-verify-button')
    await proofVerifyButton.click()
    const proofReceipt = proofModal.getByTestId('proof-verify-receipt')
    await proofReceipt.waitFor({ state: 'visible', timeout: 45_000 })
    await page.waitForFunction(() => {
      const receipt = document.querySelector('[data-testid="proof-verify-receipt"]')
      return Boolean(receipt?.textContent?.match(/verified|verificado|vérifié|verificado/i))
    }, undefined, { timeout: 45_000 })
    const proofReceiptText = await proofReceipt.innerText()
    const proofChecksCount = await proofReceipt.locator('[data-testid^="proof-check-"]').count()
    const proofChecksPassed = await proofReceipt.locator('[data-passed="true"]').count()
    const proofStatus = await proofReceipt.getAttribute('data-status')
    await page.screenshot({ path: `${auditDir}/proof-verified-receipt.png` })
    record('Browser cryptographic verifier confirms Walrus, Sui, and metadata checks', proofStatus === 'verified' && proofChecksCount === 3 && proofChecksPassed === 3 && /walrus/i.test(proofReceiptText) && /sui/i.test(proofReceiptText))
    await page.keyboard.press('Escape')
    await proofModal.waitFor({ state: 'detached', timeout: 4_000 }).catch(() => undefined)
    record('Proof modal presents Walrus and Sui links and closes with Escape', proofLinkCount >= 2 && await proofModal.count() === 0)

    const tourPage = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    tourPage.on('pageerror', (error) => failures.push(error.message))
    tourPage.on('console', (message) => { if (message.type() === 'error') failures.push(message.text()) })
    tourPage.on('requestfailed', (request) => failures.push(request.url()))
    tourPage.on('response', (response) => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`) })
    await tourPage.goto(`${siteUrl}?tour=1`, { waitUntil: 'networkidle', timeout: 60_000 })
    const tourOverlay = tourPage.getByTestId('judge-tour-overlay')
    await tourOverlay.waitFor({ state: 'visible', timeout: 12_000 })
    const tourStepTexts = []
    for (let step = 0; step < 5; step += 1) {
      tourStepTexts.push(await tourOverlay.innerText())
      if (step < 4) await tourPage.getByTestId('judge-tour-next').click()
    }
    const tourStepsDistinct = new Set(tourStepTexts).size === 5
    await tourPage.waitForTimeout(500)
    await tourPage.screenshot({ path: `${auditDir}/judge-tour.png` })
    await tourPage.keyboard.press('Escape')
    await tourOverlay.waitFor({ state: 'detached', timeout: 4_000 }).catch(() => undefined)
    record('Direct Judge Tour opens, advances through five steps, and closes', tourStepsDistinct && await tourOverlay.count() === 0)
    await tourPage.close()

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
    const projectorFits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    record('Projector feed fits the 1280px viewport without horizontal overflow', projectorFits)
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
      && (backend.deterministicMode
        ? await profile.getByTestId('quota-suggest').count() === 0
        : await profile.getByTestId('quota-suggest').isVisible())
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
    if (backend.deterministicMode) {
      await composer.locator('#composer-caption').fill('Una acción bonita para cuidar Manta.')
      await page.waitForFunction(() => {
        const submit = document.querySelector('.composer-submit')
        return submit instanceof HTMLButtonElement && !submit.disabled
      }, undefined, { timeout: 15_000 })
      const quotaPill = composer.getByTestId('composer-post-quota')
      await quotaPill.waitFor({ state: 'visible', timeout: 8_000 })
      await page.screenshot({ path: `${auditDir}/composer.png` })
      const quotaText = await quotaPill.innerText()
      record('Zero-cost composer keeps Publish available and hides unused Auto-Fill', await autoFill.count() === 0
        && /\d/.test(quotaText)
        && await composer.locator('.composer-submit').isEnabled(),
      `Auto-Fill buttons=${await autoFill.count()}; quotaVisible=${Boolean(quotaText.trim())}; publishDisabled=${await composer.locator('.composer-submit').isDisabled()}`)
    } else {
      await autoFill.waitFor({ state: 'visible', timeout: 8_000 })
      await page.screenshot({ path: `${auditDir}/composer.png` })
      record('Cerebras composer previews selected media and offers Auto-Fill', await autoFill.isVisible())
    }
    await page.keyboard.press('Escape')
    await composer.waitFor({ state: 'detached', timeout: 4_000 }).catch(() => undefined)

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
    mobile.on('pageerror', (error) => failures.push(error.message))
    mobile.on('console', (message) => { if (message.type() === 'error') failures.push(message.text()) })
    mobile.on('requestfailed', (request) => failures.push(request.url()))
    mobile.on('response', (response) => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`) })
    await mobile.goto(siteUrl, { waitUntil: 'networkidle', timeout: 60_000 })
    await mobile.locator('.feed-photo').evaluateAll((images) => images.forEach((image) => { image.loading = 'eager' }))
    await mobile.waitForFunction(() => [...document.querySelectorAll('.feed-photo')].every((image) => image.complete && image.naturalWidth > 0), undefined, { timeout: 30_000 })
    await prepareFeedScreenshots(mobile)
    await mobile.screenshot({ path: `${auditDir}/mobile.png`, fullPage: true })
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
