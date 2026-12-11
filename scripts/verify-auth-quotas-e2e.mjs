import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import { generateEphemeralPassphrase } from './_lib/random-credential.mjs'

const execFileAsync = promisify(execFile)
const siteUrl = 'https://samuelcampozano.github.io/THE-YETI-app/'
const locales = ['es', 'en', 'fr', 'pt']
const mantaHandles = [
  'BrisaMurcielago#14', 'YetiCostero#88', 'GlaciarVerde#09', 'ManabiPuro#51',
  'SolCostero#21', 'MareaClara#64', 'BrisaAzul#108', 'YetiPacifico#93',
  'EcoEsteros#45', 'HieloVerde#17',
]
const checks = []

function record(name, passed, detail = '') {
  checks.push({ name, passed, detail })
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

async function parseJson(response) {
  try { return await response.json() } catch { return null }
}

async function snapshot(admin) {
  const { data: acts, error: actError } = await admin.from('purity_acts')
    .select('*')
    .in('author_name', mantaHandles)
    .order('id', { ascending: true })
  if (actError) throw new Error('Could not read the existing Manta acts.')
  const ids = (acts ?? []).map((act) => act.id)
  const { data: comments, error: commentError } = await admin.from('purity_comments')
    .select('*')
    .in('act_id', ids)
    .order('id', { ascending: true })
  if (commentError) throw new Error('Could not read the existing Manta comments.')
  return { acts: acts ?? [], comments: comments ?? [] }
}

function isBlocked(response, body) {
  return [401, 403].includes(response.status)
    || (response.status === 400 && /row-level security|permission denied|policy|not authorized/i.test(body))
}

function hasLocales(value) {
  return Boolean(value && locales.every((language) => typeof value[language] === 'string' && value[language].trim()))
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

async function makeBlankJpeg(path) {
  await execFileAsync('magick', ['-size', '96x96', 'xc:white', '-strip', '-quality', '48', path])
  const bytes = await readFile(path)
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('Could not create the blank JPEG verification image.')
  return `data:image/jpeg;base64,${bytes.toString('base64')}`
}

async function listFiles(root) {
  const result = []
  async function walk(path) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const target = resolve(path, entry.name)
      if (entry.isDirectory()) await walk(target)
      else if (entry.isFile()) result.push(target)
    }
  }
  await walk(root)
  return result
}

async function auditPublicUi(supabaseUrl, publishableKey, serviceKey, secretValues) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const consoleErrors = []
  const failedRequests = []
  const badResponses = []
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()) })
  page.on('pageerror', (error) => consoleErrors.push(error.message))
  page.on('requestfailed', (request) => failedRequests.push(request.url()))
  page.on('response', (response) => { if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`) })

  try {
    await page.goto(siteUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 })
    await page.waitForFunction(() => document.querySelectorAll('.feed-card').length === 10, undefined, { timeout: 30_000 })
    await page.locator('.feed-photo').evaluateAll((images) => images.forEach((image) => { image.loading = 'eager' }))
    await page.waitForFunction(() => [...document.querySelectorAll('.feed-photo')].every((image) => image.complete && image.naturalWidth > 0), undefined, { timeout: 25_000 })
    const publicBrowsePass = await page.locator('.feed-card').count() === 10
      && await page.locator('[data-testid="impact-badge"]').count() === 10
    record('Public visitors can browse all ten acts without a login wall', publicBrowsePass, '10 public feed cards and impact badges')
    await page.screenshot({ path: '/tmp/yetipure-auth-audit/desktop-signed-out.png' })

    await page.getByTestId('navbar-post').click()
    const authModal = page.getByTestId('auth-modal')
    await authModal.waitFor({ state: 'visible', timeout: 8_000 })
    const localeCopy = []
    for (const language of locales) {
      if (await authModal.isVisible()) {
        await page.keyboard.press('Escape')
        await authModal.waitFor({ state: 'hidden', timeout: 5_000 })
      }
      await page.getByRole('button', { name: language.toUpperCase(), exact: true }).first().click()
      await page.getByTestId('navbar-post').click()
      await authModal.waitFor({ state: 'visible', timeout: 8_000 })
      localeCopy.push((await authModal.innerText()).trim())
    }
    record('Sign-in and account creation modal translates across four languages', new Set(localeCopy).size === 4, `${new Set(localeCopy).size}/4 distinct localized modal states`)
    await page.screenshot({ path: '/tmp/yetipure-auth-audit/auth-modal.png' })
    await page.keyboard.press('Escape')
    await authModal.waitFor({ state: 'hidden', timeout: 5_000 })

    await page.getByTestId('feed-upvote').first().click()
    await authModal.waitFor({ state: 'visible', timeout: 8_000 })
    const gatedUpvote = await authModal.isVisible()
    record('Signed-out upvote opens account access without blocking feed browsing', gatedUpvote)
    await page.keyboard.press('Escape')

    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(700)
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    await page.screenshot({ path: '/tmp/yetipure-auth-audit/mobile-signed-out.png' })
    record('Mobile public feed has no horizontal overflow', !mobileOverflow, '390 × 844')

    const bodyText = (await page.locator('body').innerText()).toLowerCase()
    const banned = ['demo mode', 'sample data', 'mock', 'powered by supabase', 'powered by cerebras', 'ai-powered']
    const visibleCopyPass = banned.every((phrase) => !bodyText.includes(phrase))
    record('Signed-out UI contains no developer or model copy', visibleCopyPass)
    const assets = await fetchBuiltFiles(siteUrl)
    const leaked = assets.some((content) => content.includes('CEREBRAS_API_KEY')
      || content.includes('SUPABASE_SERVICE_ROLE_KEY')
      || secretValues.some((secret) => secret && content.includes(secret)))
    record('Production JavaScript has no private keys', !leaked, `${assets.length} script assets scanned`)
    record('Production browser has no failed requests or console errors', badResponses.length === 0 && failedRequests.length === 0 && consoleErrors.length === 0,
      `${badResponses.length} HTTP errors; ${failedRequests.length} failed requests; ${consoleErrors.length} console errors`)
    return { publicBrowsePass, screenshots: true }
  } finally {
    await browser.close()
  }
}

async function fetchBuiltFiles(baseUrl) {
  const response = await fetch(baseUrl, { signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`Production site returned HTTP ${response.status}.`)
  const html = await response.text()
  const urls = [...html.matchAll(/<script[^>]+src=["']([^"']+)['"]/g)].map((match) => new URL(match[1], baseUrl).toString())
  return Promise.all(urls.map(async (url) => {
    const asset = await fetch(url, { signal: AbortSignal.timeout(15_000) })
    if (!asset.ok) throw new Error(`A production script returned HTTP ${asset.status}.`)
    return asset.text()
  }))
}

async function main() {
  await (await import('node:fs/promises')).mkdir('/tmp/yetipure-auth-audit', { recursive: true })
  const [privateEnv, localEnv] = await Promise.all([
    readFile('.env', 'utf8').then(parseEnv),
    readFile('.env.local', 'utf8').then(parseEnv),
  ])
  const supabaseUrl = localEnv.get('vitesupabaseurl')
  const publishableKey = localEnv.get('vitesupabasepublishablekey') ?? localEnv.get('vitesupabaseanonkey')
  const serviceKey = localEnv.get('supabaseservicerolekey')
  const managementToken = privateEnv.get('supabaseaccesstoken')
  const cerebrasKey = privateEnv.get('cerebrasapikey')
  if (!supabaseUrl || !publishableKey || !serviceKey || !managementToken) throw new Error('Live Supabase settings are incomplete.')

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const anonymous = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const origin = new URL(siteUrl).origin
  const functionUrl = (name) => `${supabaseUrl}/functions/v1/${name}`
  const anonymousHeaders = { apikey: publishableKey, 'Content-Type': 'application/json', Origin: origin }
  const baseline = await snapshot(admin)
  const { count: baselineActCount, error: countError } = await admin.from('purity_acts').select('id', { count: 'exact', head: true })
  if (countError) throw new Error('Could not count the live acts.')
  const targetAct = baseline.acts[0]
  if (baseline.acts.length !== 10 || baseline.comments.length !== 23 || !targetAct) {
    throw new Error(`Expected ten Manta acts and 23 comments; found ${baseline.acts.length} acts and ${baseline.comments.length} comments.`)
  }
  record('Baseline confirms ten Manta acts and 23 comments', true)
  record('Existing seeded rows have no account ownership', baseline.acts.every((act) => act.user_id === null) && baseline.comments.every((comment) => comment.user_id === null))

  let tempUserId
  let tempCommentId
  let userClient
  let toggledUpvote = false
  const scratch = await mkdtemp(resolve(tmpdir(), 'yeti-auth-quota-'))
  const imageData = await makeBlankJpeg(resolve(scratch, 'blank.jpg'))
  try {
    const unauthEndpoints = [
      ['suggest-purity-act', { thumbnailBase64: imageData, lang: 'es' }],
      ['publish-purity-act', { imageBase64: imageData, thumbnailBase64: imageData, category: 'good_deed', caption: 'asdf spam', sourceLang: 'es' }],
      ['publish-purity-comment', { actId: targetAct.id, body: 'Zz', sourceLang: 'es' }],
    ]
    const { count: ledgerBeforeUnauth } = await admin.from('ai_usage_ledger').select('id', { count: 'exact', head: true })
    const unauthStatuses = []
    for (const [name, body] of unauthEndpoints) {
      const response = await fetch(functionUrl(name), {
        method: 'POST',
        headers: anonymousHeaders,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(12_000),
      })
      unauthStatuses.push(response.status)
      await response.arrayBuffer()
    }
    const { count: ledgerAfterUnauth } = await admin.from('ai_usage_ledger').select('id', { count: 'exact', head: true })
    record('All three AI Edge Functions reject unauthenticated calls before model use', unauthStatuses.every((status) => status === 401) && ledgerBeforeUnauth === ledgerAfterUnauth, `${unauthStatuses.join('/')} HTTP; no ledger usage`)

    for (const [name, args] of [
      ['toggle_purity_upvote', { p_act_id: targetAct.id }],
      ['increment_purity_upvote', { act_id: targetAct.id }],
    ]) {
      const { error } = await anonymous.rpc(name, args)
      record(`Anonymous RPC ${name} is denied`, Boolean(error))
    }

    const rawHeaders = { ...anonymousHeaders, Prefer: 'return=representation' }
    const rawAct = await fetch(`${supabaseUrl}/rest/v1/purity_acts`, {
      method: 'POST', headers: rawHeaders,
      body: JSON.stringify({ author_name: 'GuestProbe#01', author_color: '#0EA5E9', category: 'good_deed', caption: 'A guest post attempt', image_url: 'https://example.invalid/photo.jpg', source_lang: 'en', translations: { en: 'A guest post attempt' } }),
      signal: AbortSignal.timeout(12_000),
    })
    const rawActText = await rawAct.text()
    record('Public direct act inserts remain blocked', isBlocked(rawAct, rawActText), `HTTP ${rawAct.status}`)
    if (rawAct.ok) {
      try { const rows = JSON.parse(rawActText); for (const row of Array.isArray(rows) ? rows : [rows]) if (row?.id) await admin.from('purity_acts').delete().eq('id', row.id) } catch { /* Remove any readable row if the API returned one. */ }
    }
    const rawComment = await fetch(`${supabaseUrl}/rest/v1/purity_comments`, {
      method: 'POST', headers: rawHeaders,
      body: JSON.stringify({ act_id: targetAct.id, author_name: 'GuestProbe#02', author_color: '#0EA5E9', body: 'A guest comment attempt', source_lang: 'en', translations: { en: 'A guest comment attempt' } }),
      signal: AbortSignal.timeout(12_000),
    })
    const rawCommentText = await rawComment.text()
    record('Public direct comment inserts remain blocked', isBlocked(rawComment, rawCommentText), `HTTP ${rawComment.status}`)
    if (rawComment.ok) {
      try { const rows = JSON.parse(rawCommentText); for (const row of Array.isArray(rows) ? rows : [rows]) if (row?.id) await admin.from('purity_comments').delete().eq('id', row.id) } catch { /* Remove any readable row if the API returned one. */ }
    }

    const storagePath = `auth-probe/${randomUUID()}.jpg`
    const rawStorage = await fetch(`${supabaseUrl}/storage/v1/object/purity-photos/${storagePath}`, {
      method: 'POST', headers: { ...anonymousHeaders, 'Content-Type': 'image/jpeg' },
      body: Buffer.from(imageData.split(',')[1], 'base64'),
      signal: AbortSignal.timeout(12_000),
    })
    const rawStorageText = await rawStorage.text()
    record('Public direct Storage uploads remain blocked', isBlocked(rawStorage, rawStorageText), `HTTP ${rawStorage.status}`)
    if (rawStorage.ok) await admin.storage.from('purity-photos').remove([storagePath])

    const email = `yeti-${randomUUID()}@example.com`
    const password = generateEphemeralPassphrase()
    const requestedHandle = `AuditYeti${Date.now().toString().slice(-8)}`
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { handle: requestedHandle },
    })
    if (createError || !created.user?.id) throw new Error('Could not create the temporary authenticated account.')
    tempUserId = created.user.id
    const { data: profile, error: profileError } = await admin.from('yeti_profiles')
      .select('id, handle, avatar_color, avatar_style')
      .eq('id', tempUserId)
      .single()
    if (profileError || profile?.id !== tempUserId || profile.handle !== requestedHandle) throw new Error('The account profile trigger did not create the requested handle.')
    record('Auth account creation automatically creates a Yeti profile', true, 'profile handle and color persisted')

    const { data: sessionData, error: signInError } = await anonymous.auth.signInWithPassword({ email, password })
    if (signInError || !sessionData.session) throw new Error('Could not sign in to the temporary account.')
    userClient = createClient(supabaseUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${sessionData.session.access_token}` } },
    })
    const authenticatedHeaders = {
      ...anonymousHeaders,
      Authorization: `Bearer ${sessionData.session.access_token}`,
      Prefer: 'return=representation',
    }
    const authenticatedRawAct = await fetch(`${supabaseUrl}/rest/v1/purity_acts`, {
      method: 'POST', headers: authenticatedHeaders,
      body: JSON.stringify({ author_name: profile.handle, author_color: profile.avatar_color, category: 'good_deed', caption: 'A direct account post', image_url: 'https://example.invalid/photo.jpg', source_lang: 'en', translations: { en: 'A direct account post' }, user_id: tempUserId }),
      signal: AbortSignal.timeout(12_000),
    })
    const authenticatedRawActText = await authenticatedRawAct.text()
    record('Authenticated direct act inserts remain blocked', isBlocked(authenticatedRawAct, authenticatedRawActText), `HTTP ${authenticatedRawAct.status}`)
    if (authenticatedRawAct.ok) {
      try { const rows = JSON.parse(authenticatedRawActText); for (const row of Array.isArray(rows) ? rows : [rows]) if (row?.id) await admin.from('purity_acts').delete().eq('id', row.id) } catch { /* Remove any readable row if the API returned one. */ }
    }
    const authenticatedRawComment = await fetch(`${supabaseUrl}/rest/v1/purity_comments`, {
      method: 'POST', headers: authenticatedHeaders,
      body: JSON.stringify({ act_id: targetAct.id, author_name: profile.handle, author_color: profile.avatar_color, body: 'A direct account comment', source_lang: 'en', translations: { en: 'A direct account comment' }, user_id: tempUserId }),
      signal: AbortSignal.timeout(12_000),
    })
    const authenticatedRawCommentText = await authenticatedRawComment.text()
    record('Authenticated direct comment inserts remain blocked', isBlocked(authenticatedRawComment, authenticatedRawCommentText), `HTTP ${authenticatedRawComment.status}`)
    if (authenticatedRawComment.ok) {
      try { const rows = JSON.parse(authenticatedRawCommentText); for (const row of Array.isArray(rows) ? rows : [rows]) if (row?.id) await admin.from('purity_comments').delete().eq('id', row.id) } catch { /* Remove any readable row if the API returned one. */ }
    }
    const authenticatedStoragePath = `auth-probe/${randomUUID()}.jpg`
    const authenticatedRawStorage = await fetch(`${supabaseUrl}/storage/v1/object/purity-photos/${authenticatedStoragePath}`, {
      method: 'POST', headers: { ...authenticatedHeaders, 'Content-Type': 'image/jpeg' },
      body: Buffer.from(imageData.split(',')[1], 'base64'),
      signal: AbortSignal.timeout(12_000),
    })
    const authenticatedRawStorageText = await authenticatedRawStorage.text()
    record('Authenticated direct Storage uploads remain blocked', isBlocked(authenticatedRawStorage, authenticatedRawStorageText), `HTTP ${authenticatedRawStorage.status}`)
    if (authenticatedRawStorage.ok) await admin.storage.from('purity-photos').remove([authenticatedStoragePath])

    const { data: initialQuota, error: quotaError } = await userClient.rpc('get_my_ai_quota')
    const initialRemaining = initialQuota?.remaining
    record('Fresh account receives the expected daily allowances', !quotaError
      && initialQuota?.limits?.post === 3
      && initialQuota?.limits?.comment === 10
      && initialQuota?.limits?.suggest === 5
      && initialRemaining?.post === 3
      && initialRemaining?.comment === 10
      && initialRemaining?.suggest === 5,
    '3 posts, 10 comments, 5 suggestions')

    const postResponse = await fetch(functionUrl('publish-purity-act'), {
      method: 'POST', headers: { ...anonymousHeaders, Authorization: `Bearer ${sessionData.session.access_token}` },
      body: JSON.stringify({ imageBase64: imageData, thumbnailBase64: imageData, authorName: 'SpoofedHandle#01', authorColor: '#FF0000', category: 'good_deed', caption: 'asdf spam', location: 'Manta, EC', sourceLang: 'es' }),
      signal: AbortSignal.timeout(20_000),
    })
    const rejectedPost = await parseJson(postResponse)
    record('Authenticated spam post is still rejected by the Cerebras gatekeeper', postResponse.status === 422 && rejectedPost?.error === 'rejected', `HTTP ${postResponse.status}`)

    const rejectedCommentResponse = await fetch(functionUrl('publish-purity-comment'), {
      method: 'POST', headers: { ...anonymousHeaders, Authorization: `Bearer ${sessionData.session.access_token}` },
      body: JSON.stringify({ actId: targetAct.id, authorName: 'SpoofedHandle#01', authorColor: '#FF0000', body: 'Zz', sourceLang: 'es' }),
      signal: AbortSignal.timeout(20_000),
    })
    const rejectedComment = await parseJson(rejectedCommentResponse)
    record('Authenticated gibberish comment is still rejected by moderation', rejectedCommentResponse.status === 422 && rejectedComment?.error === 'rejected', `HTTP ${rejectedCommentResponse.status}`)

    const goodCommentResponse = await fetch(functionUrl('publish-purity-comment'), {
      method: 'POST', headers: { ...anonymousHeaders, Authorization: `Bearer ${sessionData.session.access_token}` },
      body: JSON.stringify({ actId: targetAct.id, authorName: 'SpoofedHandle#01', authorColor: '#FF0000', body: '¡Excelente iniciativa para cuidar las playas de Manta!', sourceLang: 'es' }),
      signal: AbortSignal.timeout(20_000),
    })
    const goodCommentPayload = await parseJson(goodCommentResponse)
    const goodComment = goodCommentPayload?.comment
    tempCommentId = goodComment?.id
    const commentTranslationsPass = goodCommentResponse.status === 201
      && Boolean(tempCommentId)
      && goodComment.user_id === tempUserId
      && goodComment.author_name === profile.handle
      && hasLocales(goodComment.translations)
      && goodCommentPayload.remainingQuota?.comment === 8
    record('Authenticated comment uses the saved profile, translates, and decrements quota', commentTranslationsPass,
      `HTTP ${goodCommentResponse.status}; remaining=${goodCommentPayload?.remainingQuota?.comment ?? 'unavailable'}`)

    const { data: ledgerRows, error: ledgerError } = await admin.from('ai_usage_ledger')
      .select('id, action_type, model, prompt_tokens, completion_tokens, estimated_cost_usd')
      .eq('user_id', tempUserId)
      .eq('action_type', 'comment')
      .order('id', { ascending: false })
    const goodLedger = (ledgerRows ?? []).find((row) => row.model && row.prompt_tokens > 0 && row.completion_tokens > 0 && Number(row.estimated_cost_usd) > 0)
    record('AI usage ledger records model tokens and estimated cost', !ledgerError && Boolean(goodLedger),
      goodLedger ? `${goodLedger.model}; ${goodLedger.prompt_tokens}/${goodLedger.completion_tokens} tokens` : 'no completed comment ledger row')

    const { data: firstToggle, error: firstToggleError } = await userClient.rpc('toggle_purity_upvote', { p_act_id: targetAct.id })
    toggledUpvote = !firstToggleError && firstToggle?.liked === true
    const { data: secondToggle, error: secondToggleError } = await userClient.rpc('toggle_purity_upvote', { p_act_id: targetAct.id })
    if (!secondToggleError) toggledUpvote = secondToggle?.liked === true
    const { data: restoredAct, error: restoredError } = await admin.from('purity_acts').select('upvotes').eq('id', targetAct.id).single()
    if (!secondToggleError && secondToggle?.liked === false) toggledUpvote = false
    record('Per-account upvote toggles once and restores the original total', !firstToggleError && !secondToggleError
      && firstToggle?.liked === true
      && secondToggle?.liked === false
      && secondToggle?.upvotes === targetAct.upvotes
      && !restoredError
      && restoredAct.upvotes === targetAct.upvotes,
    `initial=${targetAct.upvotes}; after toggle pair=${restoredAct?.upvotes ?? 'unavailable'}`)

    const { data: quotaAfter, error: quotaAfterError } = await userClient.rpc('get_my_ai_quota')
    record('Daily usage reports consumed post and comment attempts', !quotaAfterError
      && quotaAfter?.used?.post === 1
      && quotaAfter?.used?.comment === 2
      && quotaAfter?.remaining?.post === 2
      && quotaAfter?.remaining?.comment === 8,
    `post=${quotaAfter?.remaining?.post ?? '?'} remaining; comment=${quotaAfter?.remaining?.comment ?? '?'} remaining`)

    if (tempCommentId) {
      const { data: deleted, error: deleteError } = await userClient.from('purity_comments').delete()
        .eq('id', tempCommentId)
        .select('id')
      record('Account can delete its own comment through RLS', !deleteError && deleted?.some((row) => row.id === tempCommentId))
      if (!deleteError) tempCommentId = undefined
    }
  } finally {
    if (toggledUpvote && userClient) await userClient.rpc('toggle_purity_upvote', { p_act_id: targetAct.id }).catch(() => undefined)
    if (tempCommentId) await admin.from('purity_comments').delete().eq('id', tempCommentId)
    if (tempUserId) await admin.auth.admin.deleteUser(tempUserId)
    await rm(scratch, { recursive: true, force: true })
  }

  const after = await snapshot(admin)
  const { count: finalActCount } = await admin.from('purity_acts').select('id', { count: 'exact', head: true })
  record('All original acts, comments, counts, and null user_id values remain intact', sameJson(baseline, after)
    && finalActCount === baselineActCount
    && baseline.acts.every((act) => act.user_id === null)
    && baseline.comments.every((comment) => comment.user_id === null),
  `${after.acts.length} acts; ${after.comments.length} comments`)

  const privateValues = [...privateEnv.entries()]
    .filter(([key]) => ['supabaseaccesstoken', 'cerebrasapikey'].includes(key))
    .map(([, value]) => value)
  privateValues.push(serviceKey)
  const uiResult = await auditPublicUi(supabaseUrl, publishableKey, serviceKey, privateValues)
  record('Production site stays public and the complete auth flow remains available', uiResult.publicBrowsePass)

  const passed = checks.filter((check) => check.passed).length
  console.log(`\n${passed}/${checks.length} checks passed`)
  if (passed !== checks.length) process.exitCode = 1
}

await main().catch((error) => {
  console.error(`Auth/quota verification failed: ${String(error?.message ?? error).replace(/sbp_[A-Za-z0-9_-]+/g, '[redacted]')}`)
  process.exitCode = 1
})
