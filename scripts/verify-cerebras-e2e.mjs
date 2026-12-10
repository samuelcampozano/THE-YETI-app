import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const execFileAsync = promisify(execFile)
const siteUrl = 'https://samuelcampozano.github.io/THE-YETI-app/'
const locales = ['es', 'en', 'fr', 'pt']
const mantaHandles = [
  'BrisaMurcielago#14', 'YetiCostero#88', 'GlaciarVerde#09', 'ManabiPuro#51',
  'SolCostero#21', 'MareaClara#64', 'BrisaAzul#108', 'YetiPacifico#93',
  'EcoEsteros#45', 'HieloVerde#17',
]
const report = []
const metrics = []

function record(name, passed, detail = '') {
  report.push({ name, passed, detail })
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

function parseEnv(source) {
  return Object.fromEntries(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    const value = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted)
    return [[match[1].toLowerCase().replace(/[^a-z0-9]/g, ''), value]]
  }))
}

async function responseJson(response) {
  try { return await response.json() } catch { return null }
}

function responseMetrics(response, payload) {
  const result = {
    status: response.status,
    latencyMs: Number(payload?.latencyMs ?? 0),
    promptTokens: Number(response.headers.get('x-cerebras-prompt-tokens') ?? 0),
    completionTokens: Number(response.headers.get('x-cerebras-completion-tokens') ?? 0),
    model: response.headers.get('x-cerebras-model') ?? '',
  }
  return result
}

async function imageDataUri(sourcePath, maxWidth, maxBytes, qualityValues) {
  const scratch = resolve('/tmp', `yeti-cerebras-image-${crypto.randomUUID()}`)
  await mkdir(scratch, { recursive: true })
  try {
    const outputPath = resolve(scratch, 'image.jpg')
    for (const quality of qualityValues) {
      await execFileAsync('magick', [sourcePath, '-auto-orient', '-resize', `${maxWidth}x${maxWidth}>`, '-strip', '-quality', String(quality), outputPath])
      const bytes = await readFile(outputPath)
      if (bytes.length <= maxBytes && bytes[0] === 0xff && bytes[1] === 0xd8) {
        return `data:image/jpeg;base64,${bytes.toString('base64')}`
      }
    }
    throw new Error(`Could not compress the JPEG below ${maxBytes} bytes.`)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

function assertCompleteTranslations(value) {
  return Boolean(value && locales.every((language) => typeof value[language] === 'string' && value[language].trim()))
}

async function listStoragePaths(admin, bucket, prefix = '') {
  const paths = []
  let offset = 0
  while (true) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, {
      limit: 1000,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    })
    if (error) throw error
    const rows = data ?? []
    for (const row of rows) {
      const path = prefix ? `${prefix}/${row.name}` : row.name
      if (row.id) paths.push(path)
      else paths.push(...await listStoragePaths(admin, bucket, path))
    }
    if (rows.length < 1000) break
    offset += rows.length
  }
  return paths.sort()
}

async function snapshotManta(admin) {
  const { data: acts, error: actError } = await admin.from('purity_acts')
    .select('id, author_name, author_color, category, caption, location, image_url, upvotes, created_at, source_lang, translations, impact_badges, ai_verified')
    .in('author_name', mantaHandles)
  if (actError) throw actError
  const actIds = (acts ?? []).map((act) => act.id)
  const { data: comments, error: commentError } = await admin.from('purity_comments')
    .select('id, act_id, author_name, body, source_lang, translations, created_at')
    .in('act_id', actIds)
  if (commentError) throw commentError
  const sortById = (rows) => [...rows].sort((left, right) => left.id.localeCompare(right.id))
  return { acts: sortById(acts ?? []), comments: sortById(comments ?? []) }
}

function sameSnapshot(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

async function main() {
  const localEnv = parseEnv(await readFile('.env.local', 'utf8'))
  const supabaseUrl = localEnv.vitesupabaseurl
  const publishableKey = localEnv.vitesupabasepublishablekey || localEnv.vitesupabaseanonkey
  const serviceRoleKey = localEnv.supabaseservicerolekey
  if (!supabaseUrl || !publishableKey || !serviceRoleKey) throw new Error('Supabase settings are incomplete in .env.local.')

  const anon = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const origin = new URL(siteUrl).origin
  const functionUrl = (name) => `${supabaseUrl}/functions/v1/${name}`
  const headers = { apikey: publishableKey, Authorization: `Bearer ${publishableKey}`, 'Content-Type': 'application/json', Origin: origin }
  const baselineManta = await snapshotManta(admin)
  const rateLimitHash = createHash('sha256').update(randomUUID()).digest('hex')
  const limitChecks = []
  for (let attempt = 0; attempt < 7; attempt += 1) {
    const { data, error } = await admin.rpc('check_ai_rate_limit', { p_ip_hash: rateLimitHash, p_limit: 6 })
    if (error) throw error
    limitChecks.push(data === true)
  }
  record('Postgres rate limiter allows six calls and blocks the seventh', limitChecks.slice(0, 6).every(Boolean) && limitChecks[6] === false, 'isolated hashed client bucket')
  const { count: baselineActCount, error: baselineCountError } = await admin.from('purity_acts').select('id', { count: 'exact', head: true })
  if (baselineCountError) throw baselineCountError
  const baselineStorage = await listStoragePaths(admin, 'purity-photos')
  const scratch = resolve('/tmp', `yetipure-cerebras-audit-${crypto.randomUUID()}`)
  await mkdir(scratch, { recursive: true })

  let temporaryActId
  let temporaryStoragePath
  let temporaryCommentId
  let failedActId
  let failedStoragePath
  let rawActId
  let rawCommentId

  try {
    const functionNames = ['suggest-purity-act', 'publish-purity-act', 'publish-purity-comment']
    let corsPass = true
    for (const name of functionNames) {
      const preflight = await fetch(functionUrl(name), {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'apikey,authorization,content-type' },
        signal: AbortSignal.timeout(12_000),
      })
      const allowedOrigin = preflight.headers.get('access-control-allow-origin')
      const okay = preflight.ok && (allowedOrigin === '*' || allowedOrigin === origin)
      corsPass &&= okay
    }
    record('All three Edge Function CORS preflights pass', corsPass, 'production origin allowed')

    const healthChecks = [
      ['suggest-purity-act', {}],
      ['publish-purity-act', {}],
      ['publish-purity-comment', {}],
    ]
    let endpointPass = true
    for (const [name, body] of healthChecks) {
      const response = await fetch(functionUrl(name), { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(12_000) })
      endpointPass &&= response.status >= 400 && response.status < 500
      await response.arrayBuffer()
    }
    record('All three Edge Functions respond with validation errors', endpointPass, 'invalid payloads rejected before model calls')

    const photoPath = resolve('..', 'YETI IMAGES SOCIAL MEDIA', '1 BrisaMurcielago#14 .jpeg')
    const thumbnailBase64 = await imageDataUri(photoPath, 512, 45 * 1024, [72, 68, 64, 60, 56, 52, 48])
    const imageBase64 = await imageDataUri(photoPath, 1200, 250 * 1024, [78, 74, 70, 66, 62, 58, 54, 50, 46])

    const suggestStartedAt = performance.now()
    const suggestResponse = await fetch(functionUrl('suggest-purity-act'), {
      method: 'POST', headers,
      body: JSON.stringify({ thumbnailBase64, lang: 'es' }),
      signal: AbortSignal.timeout(15_000),
    })
    const suggestion = await responseJson(suggestResponse)
    const suggestUsage = responseMetrics(suggestResponse, suggestion)
    if (suggestResponse.ok) {
      metrics.push({ operation: 'suggest', ...suggestUsage, clientLatencyMs: Math.round(performance.now() - suggestStartedAt) })
    }
    const suggestionPass = suggestResponse.status === 200
      && suggestion?.approved === true
      && ['clean_water', 'beach_street', 'zero_waste', 'good_deed'].includes(suggestion?.category)
      && typeof suggestion?.suggestedCaption === 'string'
      && suggestion.suggestedCaption.trim().length > 0
      && suggestion.suggestedCaption.length <= 120
    record('Snap & Auto-Fill accepts a real Manta cleanup photo', suggestionPass,
      `${suggestUsage.latencyMs || Math.round(performance.now() - suggestStartedAt)}ms; ${suggestion?.category ?? 'no category'}`)

    const beforeRejectStorage = await listStoragePaths(admin, 'purity-photos')
    const { count: beforeRejectActCount, error: beforeRejectCountError } = await admin.from('purity_acts').select('id', { count: 'exact', head: true })
    if (beforeRejectCountError) throw beforeRejectCountError
    const blankPath = resolve(scratch, 'blank-source.jpg')
    await execFileAsync('magick', ['-size', '512x512', 'xc:white', '-strip', '-quality', '48', blankPath])
    const blankImage = await readFile(blankPath)
    const blankDataUri = `data:image/jpeg;base64,${blankImage.toString('base64')}`
    const rejectedActResponse = await fetch(functionUrl('publish-purity-act'), {
      method: 'POST', headers,
      body: JSON.stringify({
        imageBase64: blankDataUri,
        thumbnailBase64: blankDataUri,
        authorName: 'CostaClara#73',
        authorColor: '#0EA5E9',
        category: 'good_deed',
        caption: 'asdf test 123',
        location: 'Manta, EC',
        sourceLang: 'es',
      }),
      signal: AbortSignal.timeout(15_000),
    })
    const rejectedAct = await responseJson(rejectedActResponse)
    if (rejectedActResponse.ok && rejectedAct?.act?.id) {
      failedActId = rejectedAct.act.id
      failedStoragePath = storagePathFromUrl(rejectedAct.act.image_url)
    }
    const afterRejectStorage = await listStoragePaths(admin, 'purity-photos')
    const { count: afterRejectActCount, error: afterRejectCountError } = await admin.from('purity_acts').select('id', { count: 'exact', head: true })
    if (afterRejectCountError) throw afterRejectCountError
    const spamRejected = rejectedActResponse.status === 422
      && rejectedAct?.error === 'rejected'
      && afterRejectActCount === beforeRejectActCount
      && sameSnapshot(beforeRejectStorage, afterRejectStorage)
    record('Spam and blank-image post is rejected before DB or Storage', spamRejected,
      `HTTP ${rejectedActResponse.status}; rows ${beforeRejectActCount}→${afterRejectActCount}; files ${beforeRejectStorage.length}→${afterRejectStorage.length}`)

    const postPayload = {
      imageBase64,
      thumbnailBase64,
      authorName: 'CuidemosLaCosta#87',
      authorColor: '#0EA5E9',
      category: 'beach_street',
      caption: 'Una mano en la orilla y menos plástico camino al mar.',
      location: 'Playa El Murciélago, Manta',
      sourceLang: 'es',
    }
    const postStartedAt = performance.now()
    const postResponse = await fetch(functionUrl('publish-purity-act'), {
      method: 'POST', headers, body: JSON.stringify(postPayload), signal: AbortSignal.timeout(20_000),
    })
    const post = await responseJson(postResponse)
    const postUsage = responseMetrics(postResponse, post)
    if (postResponse.ok) metrics.push({ operation: 'publish-purity-act', ...postUsage, clientLatencyMs: Math.round(performance.now() - postStartedAt) })
    temporaryActId = post?.act?.id
    temporaryStoragePath = post?.act?.image_url ? storagePathFromUrl(post.act.image_url) : undefined
    const postTranslationsPass = postResponse.status === 201
      && post?.act?.ai_verified === true
      && assertCompleteTranslations(post?.act?.translations)
      && assertCompleteTranslations(post?.act?.impact_badges)
      && typeof post?.act?.impact_badges?.es === 'string'
      && post.act.impact_badges.es.trim().split(/\s+/).length <= 5
    let imageHttpStatus = 0
    if (post?.act?.image_url) {
      const imageResponse = await fetch(post.act.image_url, { method: 'HEAD', signal: AbortSignal.timeout(12_000) })
      imageHttpStatus = imageResponse.status
      if (!imageResponse.ok || !imageResponse.headers.get('content-type')?.startsWith('image/')) postTranslationsPass = false
    }
    record('Gatekeeper approves a clean act with four translations and impact badges', postTranslationsPass,
      `HTTP ${postResponse.status}; image HTTP ${imageHttpStatus}; ${postUsage.latencyMs}ms, ${postUsage.promptTokens}/${postUsage.completionTokens} tokens`)

    if (!temporaryActId) throw new Error('The accepted post response did not include an act ID, so comment tests cannot continue safely.')
    const rejectedCommentResponse = await fetch(functionUrl('publish-purity-comment'), {
      method: 'POST', headers,
      body: JSON.stringify({ actId: temporaryActId, authorName: 'NubeMarina#12', authorColor: '#BAE6FD', body: 'Zz', sourceLang: 'es' }),
      signal: AbortSignal.timeout(15_000),
    })
    const rejectedComment = await responseJson(rejectedCommentResponse)
    record('Gibberish comment is rejected', rejectedCommentResponse.status === 422 && rejectedComment?.error === 'rejected', `HTTP ${rejectedCommentResponse.status}`)

    const commentStartedAt = performance.now()
    const commentResponse = await fetch(functionUrl('publish-purity-comment'), {
      method: 'POST', headers,
      body: JSON.stringify({
        actId: temporaryActId,
        authorName: 'BrisaDelMar#24',
        authorColor: '#A5F3FC',
        body: '¡Qué lindo gesto por nuestra costa! 🌊',
        sourceLang: 'es',
      }),
      signal: AbortSignal.timeout(20_000),
    })
    const comment = await responseJson(commentResponse)
    const commentUsage = responseMetrics(commentResponse, comment)
    if (commentResponse.ok) metrics.push({ operation: 'publish-purity-comment', ...commentUsage, clientLatencyMs: Math.round(performance.now() - commentStartedAt) })
    temporaryCommentId = comment?.comment?.id
    record('Gatekeeper approves and translates a friendly comment', commentResponse.status === 201
      && Boolean(temporaryCommentId)
      && assertCompleteTranslations(comment?.comment?.translations),
    `HTTP ${commentResponse.status}; ${commentUsage.latencyMs}ms, ${commentUsage.promptTokens}/${commentUsage.completionTokens} tokens`)

    const rawHeaders = { apikey: publishableKey, Authorization: `Bearer ${publishableKey}`, 'Content-Type': 'application/json', Prefer: 'return=representation' }
    const rawActResponse = await fetch(`${supabaseUrl}/rest/v1/purity_acts`, {
      method: 'POST', headers: rawHeaders,
      body: JSON.stringify({
        author_name: `RlsProbe#${crypto.randomUUID().slice(0, 6)}`,
        author_color: '#0EA5E9', category: 'good_deed', caption: 'Una luz más limpia para la costa.',
        location: 'Manta, EC', image_url: 'https://example.invalid/rls-probe.jpg', upvotes: 0,
        source_lang: 'es', translations: { es: 'Una luz más limpia para la costa.' }, impact_badges: {}, ai_verified: false,
      }),
      signal: AbortSignal.timeout(12_000),
    })
    const rawActBody = await rawActResponse.clone().text()
    const rawActRows = rawActResponse.ok ? await responseJson(rawActResponse) : null
    if (Array.isArray(rawActRows) && rawActRows[0]?.id) rawActId = rawActRows[0].id
    const { data: mantaRows, error: mantaRowsError } = await admin.from('purity_acts').select('id').in('author_name', mantaHandles).limit(1)
    if (mantaRowsError) throw mantaRowsError
    const rawCommentResponse = await fetch(`${supabaseUrl}/rest/v1/purity_comments`, {
      method: 'POST', headers: rawHeaders,
      body: JSON.stringify({
        act_id: mantaRows?.[0]?.id,
        author_name: `RlsProbe#${crypto.randomUUID().slice(0, 6)}`,
        author_color: '#0EA5E9', body: '¡Qué bonito gesto por nuestra costa!', source_lang: 'es',
        translations: { es: '¡Qué bonito gesto por nuestra costa!' },
      }),
      signal: AbortSignal.timeout(12_000),
    })
    const rawCommentBody = await rawCommentResponse.clone().text()
    const rawCommentRows = rawCommentResponse.ok ? await responseJson(rawCommentResponse) : null
    if (Array.isArray(rawCommentRows) && rawCommentRows[0]?.id) rawCommentId = rawCommentRows[0].id
    const blockedStatus = (response, body) => [401, 403].includes(response.status)
      || (response.status === 400 && /row-level security|permission denied|policy/i.test(body))
    const lockdownPass = blockedStatus(rawActResponse, rawActBody) && blockedStatus(rawCommentResponse, rawCommentBody)
    record('Direct public REST inserts are blocked by RLS lockdown', lockdownPass,
      `acts HTTP ${rawActResponse.status}; comments HTTP ${rawCommentResponse.status}`)

    const storageProbePath = `rls-probe/${crypto.randomUUID()}.jpg`
    const rawStorageResponse = await fetch(`${supabaseUrl}/storage/v1/object/purity-photos/${storageProbePath}`, {
      method: 'POST',
      headers: { apikey: publishableKey, Authorization: `Bearer ${publishableKey}`, 'Content-Type': 'image/jpeg' },
      body: blankImage,
      signal: AbortSignal.timeout(12_000),
    })
    const rawStorageBody = await rawStorageResponse.clone().text()
    let probeWasCreated = rawStorageResponse.ok
    if (probeWasCreated) {
      await admin.storage.from('purity-photos').remove([storageProbePath])
      probeWasCreated = (await admin.storage.from('purity-photos').list('rls-probe', { limit: 100 }))
        .data?.some((item) => item.name === storageProbePath.split('/').at(-1)) ?? false
    }
    record('Direct public Storage uploads are blocked by RLS lockdown',
      blockedStatus(rawStorageResponse, rawStorageBody) && !probeWasCreated,
      `Storage HTTP ${rawStorageResponse.status}`)

    if (temporaryCommentId) {
      const { error } = await admin.from('purity_comments').delete().eq('id', temporaryCommentId)
      if (error) throw new Error('Could not remove the temporary verification comment.')
      temporaryCommentId = undefined
    }
    if (temporaryActId) {
      const { error } = await admin.from('purity_acts').delete().eq('id', temporaryActId)
      if (error) throw new Error('Could not remove the temporary verification act.')
      temporaryActId = undefined
    }
    if (temporaryStoragePath) {
      const { error } = await admin.storage.from('purity-photos').remove([temporaryStoragePath])
      if (error) throw new Error('Could not remove the temporary verification photo.')
      temporaryStoragePath = undefined
    }

    const response = await fetch(siteUrl, { signal: AbortSignal.timeout(12_000) })
    if (!response.ok) throw new Error(`Production site returned HTTP ${response.status}.`)
    const html = await response.text()
    record('Production site responds with YetiPure metadata', html.includes('YetiPure — Proof of Purity'), siteUrl)

    let playwright
    try { playwright = await import('playwright') } catch { throw new Error('Playwright is not installed for the production browser audit.') }
    const browser = await playwright.chromium.launch({ headless: true })
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
      const consoleErrors = []
      const failedRequests = []
      const badResponses = []
      page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()) })
      page.on('pageerror', (error) => consoleErrors.push(error.message))
      page.on('requestfailed', (request) => failedRequests.push(request.url()))
      page.on('response', (item) => { if (item.status() >= 400) badResponses.push(`${item.status()} ${item.url()}`) })
      await page.goto(siteUrl, { waitUntil: 'domcontentloaded', timeout: 15_000 })
      try {
        await page.waitForFunction(() => document.querySelectorAll('.feed-card').length >= 10, undefined, { timeout: 30_000 })
      } catch (error) {
        console.error(`feed_render_diagnostic=${JSON.stringify({ cards: await page.locator('.feed-card').count(), url: page.url(), consoleErrors: consoleErrors.length, failedRequests: failedRequests.length, badResponses: badResponses.length })}`)
        throw error
      }
      await page.locator('.feed-photo').evaluateAll((images) => images.forEach((image) => { image.loading = 'eager' }))
      await page.waitForFunction(() => [...document.querySelectorAll('.feed-photo')].every((image) => image.complete && image.naturalWidth > 0), undefined, { timeout: 20_000 })

      const freshManta = await snapshotManta(admin)
      const imageCount = await page.locator('.feed-photo').count()
      const logo = await page.locator('img[src*="yeti-logo.png"]').first().evaluate((image) => image.complete && image.naturalWidth > 0)
      const badgeCount = await page.locator('[data-testid="impact-badge"]').count()
      record('All ten Manta photos and Yeti logo load', imageCount === 10 && logo && badgeCount === 10, `${imageCount} photos; ${badgeCount} impact badges`)
      const allVerified = freshManta.acts.length === 10 && freshManta.acts.every((act) => act.ai_verified && assertCompleteTranslations(act.impact_badges))
      record('All ten existing Manta acts are verified and backfilled', allVerified, `${freshManta.acts.filter((act) => act.ai_verified).length}/10 verified`)

      for (const act of freshManta.acts) {
        const card = page.locator(`[data-act-id="${act.id}"]`)
        if (!(await card.locator('.comments-panel').count())) await card.locator('.comments-toggle').click()
        await card.locator('.comments-panel').waitFor({ state: 'visible', timeout: 10_000 })
        await page.waitForFunction((id) => document.querySelector(`[data-act-id="${id}"] .comments-list`)?.getAttribute('aria-busy') === 'false', act.id, { timeout: 10_000 })
      }

      const commentsByAct = new Map()
      for (const comment of freshManta.comments) commentsByAct.set(comment.act_id, [...(commentsByAct.get(comment.act_id) ?? []), comment])
      let translatedActs = 0
      let translatedBadges = 0
      let translatedComments = 0
      let uiLocales = 0
      const localeText = { es: 'pureza global', en: 'global purity', fr: 'pureté mondiale', pt: 'pureza global' }
      for (const language of locales) {
        const code = language.toUpperCase()
        await page.getByRole('button', { name: code, exact: true }).first().click()
        await page.waitForTimeout(250)
        const bodyCopy = (await page.locator('body').innerText()).toLowerCase()
        if (bodyCopy.includes(localeText[language])) uiLocales += 1
        for (const act of freshManta.acts) {
          const card = page.locator(`[data-act-id="${act.id}"]`)
          const caption = (await card.locator('.feed-caption').innerText()).trim()
          const badge = (await card.locator('[data-testid="impact-badge"]').innerText()).trim()
          if (caption === act.translations?.[language]) translatedActs += 1
          if (badge.includes(act.impact_badges?.[language] ?? '\u0000')) translatedBadges += 1
        }
        for (const comment of freshManta.comments) {
          const body = (await page.locator(`[data-comment-id="${comment.id}"] p`).innerText()).trim()
          if (body === comment.translations?.[language]) translatedComments += 1
        }
      }
      record('Four-language UI chrome updates', uiLocales === 4, `${uiLocales}/4 locales`)
      record('All ten captions and badges translate in all locales', translatedActs === 40 && translatedBadges === 40, `${translatedActs}/40 captions; ${translatedBadges}/40 badges`)
      record('All seeded comments translate in all locales', translatedComments === freshManta.comments.length * 4, `${translatedComments}/${freshManta.comments.length * 4} translations`)

      const visibleCopy = (await page.locator('body').innerText()).toLowerCase()
      const banned = ['powered by cerebras', 'powered by supabase', 'demo mode', 'sample data', 'mock', 'test post', 'lorem ipsum', 'ai-powered demo']
      const bannedFound = banned.filter((phrase) => visibleCopy.includes(phrase))
      record('Visible production copy has no banned meta text', bannedFound.length === 0, bannedFound.join(', ') || 'clean')
      const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      record('Desktop feed fits the stage viewport', !horizontalOverflow, '1280 × 800')
      await mkdir('/tmp/yetipure-cerebras-audit', { recursive: true })
      await page.screenshot({ path: '/tmp/yetipure-cerebras-audit/desktop.png', fullPage: true })

      await page.getByRole('button', { name: /post|publicar|publier/i }).first().click()
      const composer = page.getByRole('dialog')
      await composer.waitFor({ state: 'visible', timeout: 10_000 })
      const sourcePhoto = resolve('..', 'YETI IMAGES SOCIAL MEDIA', '1 BrisaMurcielago#14 .jpeg')
      await composer.locator('input[type="file"]').setInputFiles(sourcePhoto)
      const autoFill = page.getByTestId('suggest-purity-act')
      await autoFill.waitFor({ state: 'visible', timeout: 10_000 })
      const autoFillStartedAt = performance.now()
      await autoFill.click()
      await page.waitForFunction(() => Boolean(document.querySelector('.composer-field textarea')?.value?.trim()), undefined, { timeout: 8_000 })
      const autoFillMs = Math.round(performance.now() - autoFillStartedAt)
      record('Composer Snap & Auto-Fill returns an editable caption', autoFillMs < 6000, `${autoFillMs}ms`)
      await page.keyboard.press('Escape')
      await composer.waitFor({ state: 'hidden', timeout: 10_000 })

      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(700)
      const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      record('Mobile feed has no horizontal overflow', !mobileOverflow, '390 × 844')
      await page.screenshot({ path: '/tmp/yetipure-cerebras-audit/mobile.png', fullPage: true })
      record('Production browser has no failed requests or console errors', badResponses.length === 0 && failedRequests.length === 0 && consoleErrors.length === 0,
        `${badResponses.length} bad responses; ${failedRequests.length} failed requests; ${consoleErrors.length} console errors`)
      await browser.close()
    } catch (error) {
      await browser.close()
      throw error
    }

    const privateEnv = parseEnv(await readFile('.env', 'utf8'))
    const secret = Object.entries(privateEnv).find(([key]) => key.toLowerCase().replace(/[^a-z0-9]/g, '') === 'cerebrasapikey')?.[1]
    const distFiles = await fetchBuiltFiles(siteUrl)
    const leaked = distFiles.some((content) => content.includes('CEREBRAS_API_KEY') || (secret && content.includes(secret)))
    record('Cerebras key is absent from the production bundle', !leaked, `${distFiles.length} built assets scanned`)
  } finally {
    if (temporaryCommentId) await admin.from('purity_comments').delete().eq('id', temporaryCommentId)
    if (rawCommentId) await admin.from('purity_comments').delete().eq('id', rawCommentId)
    if (temporaryActId) await admin.from('purity_acts').delete().eq('id', temporaryActId)
    if (failedActId) await admin.from('purity_acts').delete().eq('id', failedActId)
    if (rawActId) await admin.from('purity_acts').delete().eq('id', rawActId)
    const objectPaths = [temporaryStoragePath, failedStoragePath].filter(Boolean)
    if (objectPaths.length) await admin.storage.from('purity-photos').remove(objectPaths)
    await rm(scratch, { recursive: true, force: true })
    const finalManta = await snapshotManta(admin)
    record('All original Manta posts and comments remain unchanged', sameSnapshot(baselineManta, finalManta), `${finalManta.acts.length} acts; ${finalManta.comments.length} comments`)
    const { count: finalActCount } = await admin.from('purity_acts').select('id', { count: 'exact', head: true })
    const finalStorage = await listStoragePaths(admin, 'purity-photos')
    record('Temporary verification rows and files were removed', finalActCount === baselineActCount && sameSnapshot(baselineStorage, finalStorage),
      `rows ${baselineActCount}→${finalActCount}; files ${baselineStorage.length}→${finalStorage.length}`)
  }

  const metricsDir = '/tmp/yetipure-cerebras-audit'
  await mkdir(metricsDir, { recursive: true })
  await writeFile(resolve(metricsDir, 'metrics.json'), `${JSON.stringify({ generatedAt: new Date().toISOString(), metrics }, null, 2)}\n`, 'utf8')
  console.log(`\n${report.filter((item) => item.passed).length}/${report.length} checks passed`)
  console.log(`AI_USAGE_METRICS ${JSON.stringify(metrics)}`)
  if (report.some((item) => !item.passed)) process.exitCode = 1
}

function storagePathFromUrl(value) {
  const url = new URL(value)
  const marker = '/storage/v1/object/public/purity-photos/'
  const index = url.pathname.indexOf(marker)
  if (index < 0) throw new Error('The generated photo URL is outside the expected bucket.')
  return decodeURIComponent(url.pathname.slice(index + marker.length))
}

async function fetchBuiltFiles(baseUrl) {
  const html = await (await fetch(baseUrl)).text()
  const sources = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/g)].map((match) => new URL(match[1], baseUrl).toString())
  return Promise.all(sources.map(async (url) => {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Could not fetch the production bundle (HTTP ${response.status}).`)
    return response.text()
  }))
}

await main().catch((error) => {
  console.error(`Cerebras verification stopped: ${String(error?.message ?? error).replace(/sbp_[A-Za-z0-9_-]+/g, '[redacted]')}`)
  process.exitCode = 1
}).finally(() => {
  const failed = report.filter((item) => !item.passed)
  if (failed.length) process.exitCode = 1
})
