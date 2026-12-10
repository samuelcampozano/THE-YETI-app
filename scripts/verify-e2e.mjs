import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const timeoutMs = Number(process.env.YETIPURE_VERIFY_TIMEOUT ?? 12_000)
const report = []

function record(name, passed, detail = '') {
  report.push({ name, passed, detail })
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

function safeMessage(error) {
  return String(error?.message ?? error ?? 'Unknown error')
    .replace(/sbp_[A-Za-z0-9_-]+/g, '[redacted]')
    .replace(/eyJ[A-Za-z0-9._-]{20,}/g, '[redacted]')
    .replace(/https?:\/\/[^\s]+\?[A-Za-z0-9_=&%-]+/g, '[redacted URL]')
}

function parseEnv(source) {
  const values = {}
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
    if (!match) continue
    values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return values
}

async function loadLocalEnv() {
  const combined = {}
  for (const path of ['.env', '.env.local']) {
    try { Object.assign(combined, parseEnv(await readFile(path, 'utf8'))) } catch {}
  }
  return combined
}

function withTimeout(promise, label, ms = timeoutMs) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms) }),
  ]).finally(() => clearTimeout(timer))
}

const mantaHandles = [
  'BrisaMurcielago#14', 'YetiCostero#88', 'GlaciarVerde#09', 'ManabiPuro#51',
  'SolCostero#21', 'MareaClara#64', 'BrisaAzul#108', 'YetiPacifico#93',
  'EcoEsteros#45', 'HieloVerde#17',
]

function contentForLocale(row, locale, field) {
  return row.translations?.[locale] || row[field] || ''
}

function sameCopy(actual, expected) {
  return String(actual).normalize('NFC').replace(/\s+/g, ' ').trim() === String(expected).normalize('NFC').replace(/\s+/g, ' ').trim()
}

function bannedCopyIn(text) {
  const lower = text.toLowerCase()
  const phrases = [
    'esto lo ven los clientes', 'vista previa', 'demo mode', 'sample data', 'mock', 'test post',
    'powered by supabase', 'connect your backend', 'admin view', 'lorem ipsum',
    'welcome to our revolutionary platform', 'seamless experience', 'unlock the power of',
    'empowering communities', 'next-gen',
  ]
  return [
    ...phrases.filter((phrase) => lower.includes(phrase)),
    ...(lower.match(/\b(?:demo|sample|mock|test|ai|supabase|developer|backend|admin)\b/g) ?? []),
  ]
}

async function verifyFrontend(actions = {}) {
  const baseUrl = (process.env.YETIPURE_URL || 'http://127.0.0.1:5173').replace(/\/$/, '')
  const actRows = actions.acts ?? []
  const commentRows = actions.comments ?? []
  let response
  try {
    response = await fetch(baseUrl, { signal: AbortSignal.timeout(timeoutMs) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const html = await response.text()
    if (!html.includes('YetiPure — Proof of Purity')) throw new Error('YetiPure title metadata is missing')
    record('Frontend responds with YetiPure metadata', true, baseUrl)
  } catch (error) {
    record('Frontend responds with YetiPure metadata', false, safeMessage(error))
    return
  }

  let chromium
  try {
    const playwright = await import('playwright')
    chromium = playwright.chromium
  } catch {
    record('Headless browser audit', false, 'Playwright is not installed; HTTP metadata check passed')
    return
  }

  let browser
  const consoleErrors = []
  const brokenImages = []
  const failedRequests = []
  const badResponses = []
  let browserCommentBody
  let browserActCaption
  try {
    browser = await chromium.launch({ headless: true })
  } catch (error) {
    record('Headless browser audit', false, `Chromium is unavailable: ${safeMessage(error)}`)
    return
  }

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, hasTouch: true })
    await page.addInitScript(() => {
      Object.defineProperty(window, '__yetipureShareCapture', { configurable: true, writable: true, value: { copied: '', native: null } })
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text) => { window.__yetipureShareCapture.copied = text } },
      })
    })
    page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()) })
    page.on('pageerror', (error) => consoleErrors.push(error.message))
    page.on('requestfailed', (request) => failedRequests.push(`${request.url()} ${request.failure()?.errorText ?? ''}`))
    page.on('response', (item) => { if (item.status() >= 400) badResponses.push(`${item.status()} ${item.url()}`) })
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs })
    await page.waitForFunction(() => document.querySelectorAll('.feed-photo').length >= 10, undefined, { timeout: timeoutMs })
    await page.waitForFunction((ids) => ids.every((id) => document.querySelector(`[data-act-id="${id}"] .feed-photo`)), actRows.map((act) => act.id), { timeout: timeoutMs })
    await page.locator('.feed-photo').evaluateAll((images) => images.forEach((image) => { image.loading = 'eager' }))
    await page.waitForFunction(() => [...document.querySelectorAll('.feed-photo')].every((image) => image.complete && image.naturalWidth > 0), undefined, { timeout: 20_000 })
    await page.locator('body').evaluate((body) => body.scrollTo(0, body.scrollHeight))
    await page.waitForTimeout(400)
    await mkdir('.test-artifacts', { recursive: true })
    await page.screenshot({ path: '.test-artifacts/yetipure-desktop.png', fullPage: true })

    const imageResults = await page.locator('img').evaluateAll((images) => images.map((image) => ({ src: image.currentSrc || image.src, ok: image.complete && image.naturalWidth > 0 })))
    brokenImages.push(...imageResults.filter((image) => !image.ok).map((image) => image.src))
    record('Frontend images load', brokenImages.length === 0, `${imageResults.length} checked`)
    const mantaImageResults = await Promise.all(actRows.map(async (act) => {
      const image = page.locator(`[data-act-id="${act.id}"] .feed-photo`)
      if (!(await image.count())) return { author: act.author_name, ok: false }
      return {
        author: act.author_name,
        ok: await image.evaluate((item) => item.complete && item.naturalWidth > 0),
      }
    }))
    record('All ten Manta photos render at natural size', mantaImageResults.length === 10 && mantaImageResults.every((item) => item.ok), `${mantaImageResults.filter((item) => item.ok).length}/10 loaded`)
    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    record('Stage layout has no horizontal overflow', !desktopOverflow, '1280 × 800')
    const logoStatus = await page.locator('img[src*="yeti-logo.png"]').first().evaluate((image) => ({ complete: image.complete, width: image.naturalWidth }))
    record('Custom Yeti logo loads', logoStatus.complete && logoStatus.width > 0, `${logoStatus.width}px wide`)

    await page.locator('.feed-photo').first().click()
    const lightbox = page.getByTestId('photo-lightbox')
    await lightbox.waitFor({ state: 'visible', timeout: timeoutMs })
    const expandedImage = await lightbox.locator('img').first().evaluate((image) => ({ complete: image.complete, width: image.naturalWidth }))
    record('Photo lightbox opens with a loaded image', expandedImage.complete && expandedImage.width > 0, `${expandedImage.width}px wide`)
    await page.getByTestId('lightbox-close').click()
    await lightbox.waitFor({ state: 'hidden', timeout: timeoutMs })
    record('Photo lightbox closes cleanly', true, 'viewer dismissed')

    const shareButton = page.getByTestId('share-button').first()
    await shareButton.click()
    await page.waitForFunction(() => Boolean(window.__yetipureShareCapture?.copied), undefined, { timeout: timeoutMs })
    await page.locator('.share-button-wrap [role="status"]').waitFor({ state: 'visible', timeout: timeoutMs })
    const copiedShare = await page.evaluate(() => window.__yetipureShareCapture?.copied ?? '')
    record('Desktop share copies an act link', typeof copiedShare === 'string' && copiedShare.startsWith(new URL(baseUrl).origin), copiedShare ? 'share link copied' : 'clipboard did not receive a link')

    const bodyText = await page.locator('body').innerText()
    const leaks = bannedCopyIn(bodyText)
    record('Visible copy avoids banned meta text', leaks.length === 0, leaks.length ? leaks.join(', ') : 'clean')

    const languagePill = (code) => page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') }).first()
    const localeSamples = { es: 'pureza global', en: 'global purity', fr: 'pureté mondiale', pt: 'pureza global' }
    const commentTitles = { es: 'Lo que dicen', en: 'The good word', fr: 'Les bons mots', pt: 'Palavras boas' }
    const commentsByAct = new Map()
    for (const comment of commentRows) commentsByAct.set(comment.act_id, [...(commentsByAct.get(comment.act_id) ?? []), comment])
    let commentCountsMatch = true
    for (const act of actRows) {
      const card = page.locator(`[data-act-id="${act.id}"]`)
      if (!(await card.locator('.comments-panel').count())) await card.locator('.comments-toggle').click()
      const panel = card.locator('.comments-panel')
      await panel.waitFor({ state: 'visible', timeout: timeoutMs })
      const expectedComments = commentsByAct.get(act.id) ?? []
      await page.waitForFunction((id) => document.querySelector(`[data-act-id="${id}"] .comments-list`)?.getAttribute('aria-busy') === 'false', act.id, { timeout: timeoutMs })
      const visibleCount = await card.locator('.comment-item').count()
      const reportedCount = Number((await card.locator('.comments-toggle span').innerText()).trim())
      if (expectedComments.length) await card.locator('.comment-item').first().waitFor({ state: 'visible', timeout: timeoutMs })
      commentsByAct.set(act.id, expectedComments)
      if (visibleCount !== expectedComments.length || reportedCount !== expectedComments.length) {
        commentCountsMatch = false
        record(`Comment count matches for ${act.author_name}`, false, `database=${expectedComments.length}, visible=${visibleCount}, pill=${reportedCount}`)
      }
    }
    record('Comment pills and panels match live counts', commentCountsMatch, 'all ten cards checked against Supabase')
    const allCommentsVisible = actRows.length === 10 && actRows.every((act) => {
      const expected = commentsByAct.get(act.id) ?? []
      return expected.length >= 2 && expected.every((comment) => Boolean(comment.id))
    })
    record('Every Manta post shows its database comments', allCommentsVisible, `${commentRows.length} replies across ${commentsByAct.size} posts`)

    let chromeLocalePasses = 0
    let actCopyPasses = 0
    let locationCopyPasses = 0
    let commentCopyPasses = 0
    let naturalCopyLocales = 0
    for (const [locale, sample] of Object.entries(localeSamples)) {
      const code = locale.toUpperCase()
      const button = languagePill(code)
      if (!(await button.count())) continue
      await button.click()
      await page.waitForTimeout(320)
      const chrome = (await page.locator('body').innerText()).toLowerCase().includes(sample)
      const title = await page.locator('.comments-panel').first().locator('.comments-title').innerText()
      if (chrome && title === commentTitles[locale]) chromeLocalePasses += 1
      for (const act of actRows) {
        const card = page.locator(`[data-act-id="${act.id}"]`)
        const actual = await card.locator('.feed-caption').innerText()
        if (sameCopy(actual, contentForLocale(act, locale, 'caption'))) actCopyPasses += 1
        if (act.location) {
          const actualLocation = await card.locator('.feed-location').innerText()
          const translatedLocation = act.translations?.locations?.[locale] || act.location
          if (sameCopy(actualLocation, translatedLocation)) locationCopyPasses += 1
        }
      }
      for (const comment of commentRows) {
        const commentText = page.locator(`[data-comment-id="${comment.id}"] p`)
        const actual = await commentText.innerText()
        if (sameCopy(actual, contentForLocale(comment, locale, 'body'))) commentCopyPasses += 1
      }
      const localizedText = await page.locator('body').innerText()
      const leakedCopy = bannedCopyIn(localizedText)
      if (!leakedCopy.length) naturalCopyLocales += 1
      else record(`Visible copy remains natural in ${locale.toUpperCase()}`, false, leakedCopy.join(', '))
    }
    record('All four locales update the UI and comments panel', chromeLocalePasses === 4, `${chromeLocalePasses}/4 locales`)
    record('All ten Manta captions translate in every locale', actRows.length === 10 && actCopyPasses === actRows.length * 4, `${actCopyPasses}/${actRows.length * 4} caption checks`)
    const locationChecks = actRows.filter((act) => act.location).length * 4
    record('Manta locations follow the selected locale', locationChecks === 0 || locationCopyPasses === locationChecks, `${locationCopyPasses}/${locationChecks} location checks`)
    record('All Manta comments translate in every locale', commentRows.length > 0 && commentCopyPasses === commentRows.length * 4, `${commentCopyPasses}/${commentRows.length * 4} comment checks`)
    record('No banned AI or developer copy appears in any locale', naturalCopyLocales === 4, `${naturalCopyLocales}/4 locales clean`)

    if (actRows[0]) {
      const translatedCard = page.locator(`[data-act-id="${actRows[0].id}"]`)
      const originalToggle = translatedCard.locator('.content-language-toggle').first()
      if (await originalToggle.count()) {
        await originalToggle.click()
        await page.waitForFunction(({ id, expected }) => document.querySelector(`[data-act-id="${id}"] .feed-caption`)?.textContent?.trim() === expected.trim(), {
          id: actRows[0].id,
          expected: actRows[0].caption,
        }, { timeout: timeoutMs })
        record('Original caption can be revealed', sameCopy(await translatedCard.locator('.feed-caption').innerText(), actRows[0].caption), 'source copy revealed')
        await originalToggle.click()
      } else {
        record('Original caption can be revealed', false, 'translation toggle is missing')
      }
      await translatedCard.locator('.feed-photo').click()
      const translatedLightbox = page.getByTestId('photo-lightbox')
      await translatedLightbox.waitFor({ state: 'visible', timeout: timeoutMs })
      const lightboxCaption = await translatedLightbox.locator('.photo-lightbox p').nth(1).innerText()
      record('Lightbox caption follows the selected locale', sameCopy(lightboxCaption, contentForLocale(actRows[0], 'pt', 'caption')), 'translated act caption displayed')
      await page.getByTestId('lightbox-close').click()
      await translatedLightbox.waitFor({ state: 'hidden', timeout: timeoutMs })
    }

    const leaderboardNames = await page.locator('.desktop-leader [data-testid="leaderboard-yeti"] .leader-name').allTextContents()
    const targetLeaderboardNames = mantaHandles.filter((name) => leaderboardNames.includes(name))
    record('Leaderboard ranks all ten Manta Yetis', targetLeaderboardNames.length === mantaHandles.length, `${targetLeaderboardNames.length}/10 Manta Yetis ranked (${leaderboardNames.length} visible rows)`)
    const leaderboardYeti = page.locator('.desktop-leader [data-testid="leaderboard-yeti"]').first()
    const selectedYeti = await leaderboardYeti.locator('.leader-name').innerText()
    await leaderboardYeti.click()
    await page.getByTestId('leader-filter-clear').waitFor({ state: 'visible', timeout: timeoutMs })
    const filteredCount = await page.locator('.feed-card').count()
    const expectedFilteredCount = (actions.allActs ?? actRows).filter((act) => act.author_name === selectedYeti).length
    record('Leaderboard filters the feed by Yeti', filteredCount === expectedFilteredCount && filteredCount > 0, `${filteredCount} matching acts`)
    await page.getByTestId('leader-filter-clear').click()
    await page.waitForFunction((count) => document.querySelectorAll('.feed-card').length === count, (actions.allActs ?? actRows).length, { timeout: timeoutMs })
    record('Leaderboard filter clears cleanly', true, 'all acts restored')

    const enButton = languagePill('EN')
    await enButton.click()
    const purityButton = page.locator(`[data-act-id="${actions.testActId}"] .pure-button`).first()
    if (await purityButton.count()) {
      actions.expectUiUpvote?.()
      await purityButton.click()
      await page.waitForTimeout(1200)
      const pressed = await purityButton.getAttribute('aria-pressed')
      record('Stay Pure reaction responds', pressed === 'true', pressed === 'true' ? 'reaction selected' : 'reaction did not select')
      if (actions.restoreUpvote && pressed === 'true') {
        const restore = await actions.restoreUpvote()
        record('Feed reaction count restored after QA', !restore?.error, restore?.error ? safeMessage(restore.error) : 'original count restored')
      }
    } else {
      record('Stay Pure reaction responds', false, 'Stay Pure button not found')
    }

    const postButton = page.getByRole('button', { name: /post purity|post/i }).first()
    if (await postButton.count()) {
      await postButton.click()
      await page.waitForTimeout(300)
      const modalVisible = await page.getByRole('dialog').count().then((count) => count > 0).catch(() => false)
      record('Composer opens', modalVisible, modalVisible ? 'dialog opened' : 'dialog not found')
      await page.keyboard.press('Escape')
      await page.waitForTimeout(200)
    } else {
      record('Composer opens', false, 'Post button not found')
    }

    const firstCard = page.locator(`[data-act-id="${actions.testActId ?? actRows[0]?.id ?? ''}"]`)
    const commentToggle = firstCard.locator('.comments-toggle')
    if ((await commentToggle.getAttribute('aria-expanded')) !== 'true') await commentToggle.click()
    const commentsPanel = firstCard.locator('.comments-panel')
    await commentsPanel.waitFor({ state: 'visible', timeout: timeoutMs })
    await firstCard.locator('.comment-item').first().waitFor({ state: 'visible', timeout: timeoutMs })
    const commentForLatency = `Qué linda está la costa esta mañana 🌊 ${Date.now().toString().slice(-5)}`
    browserCommentBody = commentForLatency
    await languagePill('ES').click()
    const replyInput = commentsPanel.locator('.comment-reply input')
    await replyInput.fill(commentForLatency)
    const commentStartedAt = Date.now()
    await commentsPanel.locator('.comment-reply button[type="submit"]').click()
    await page.getByText(commentForLatency, { exact: true }).waitFor({ state: 'visible', timeout: timeoutMs })
    const commentSubmitMs = Date.now() - commentStartedAt
    record('New comment appears without waiting for translation', commentSubmitMs < 3500, `${commentSubmitMs}ms to render`)
    const translatedComment = await actions.waitForCommentTranslations?.(commentForLatency)
    const commentTranslationReady = translatedComment?.source_lang === 'es' && ['es', 'en', 'fr', 'pt'].every((locale) => translatedComment.translations?.[locale])
    record('New comment translation arrives in the background', Boolean(commentTranslationReady), commentTranslationReady ? 'four locales stored' : 'translation map incomplete')
    if (commentTranslationReady) {
      await languagePill('EN').click()
      const translatedCommentNode = page.locator(`[data-comment-id="${translatedComment.id}"] p`)
      await page.waitForFunction(({ id, expected }) => document.querySelector(`[data-comment-id="${id}"] p`)?.textContent?.trim() === expected.trim(), {
        id: translatedComment.id,
        expected: translatedComment.translations.en,
      }, { timeout: 6000 })
      record('New comment translation reaches the open feed live', sameCopy(await translatedCommentNode.innerText(), translatedComment.translations.en), 'Realtime updated the visible reply')
      await languagePill('ES').click()
    }
    const commentCleanup = await actions.removeUiComment?.(commentForLatency)
    record('Temporary public reply removed', !commentCleanup?.error, commentCleanup?.error ? safeMessage(commentCleanup.error) : 'reply removed')
    if (!commentCleanup?.error) browserCommentBody = undefined

    const spanishPostButton = page.getByRole('button', { name: /publicar/i }).first()
    await spanishPostButton.click()
    const composer = page.getByRole('dialog')
    await composer.waitFor({ state: 'visible', timeout: timeoutMs })
    await composer.locator('input[type="file"]').setInputFiles(resolve('public/favicon.png'))
    await composer.locator('.composer-category').filter({ hasText: 'Buen gesto' }).click()
    const actForLatency = `Más manos por una costa limpia 🌊 · ${Date.now().toString().slice(-5)}`
    browserActCaption = actForLatency
    await composer.locator('textarea').fill(actForLatency)
    await composer.locator('.composer-location input').fill('Manta, EC')
    const postStartedAt = Date.now()
    await composer.locator('button[type="submit"]').click()
    await page.locator('.feed-caption').filter({ hasText: actForLatency }).first().waitFor({ state: 'visible', timeout: 15_000 })
    const postSubmitMs = Date.now() - postStartedAt
    record('New post appears without waiting for translation', postSubmitMs < 6000, `${postSubmitMs}ms to render`)
    const translatedAct = await actions.waitForActTranslations?.(actForLatency)
    const actTranslationReady = translatedAct?.source_lang === 'es' && ['es', 'en', 'fr', 'pt'].every((locale) => translatedAct.translations?.[locale])
    record('New post translation arrives in the background', Boolean(actTranslationReady), actTranslationReady ? 'four locales stored' : 'translation map incomplete')
    if (actTranslationReady) {
      await languagePill('EN').click()
      const translatedActNode = page.locator(`[data-act-id="${translatedAct.id}"] .feed-caption`)
      await page.waitForFunction(({ id, expected }) => document.querySelector(`[data-act-id="${id}"] .feed-caption`)?.textContent?.trim() === expected.trim(), {
        id: translatedAct.id,
        expected: translatedAct.translations.en,
      }, { timeout: 6000 })
      record('New post translation reaches the feed live', sameCopy(await translatedActNode.innerText(), translatedAct.translations.en), 'Realtime updated the visible caption')
    }
    const actCleanup = await actions.removeUiAct?.(actForLatency)
    record('Temporary community post removed', !actCleanup?.error, actCleanup?.error ? safeMessage(actCleanup.error) : 'post and photo removed')
    if (!actCleanup?.error) browserActCaption = undefined

    await page.getByRole('dialog').waitFor({ state: 'hidden', timeout: timeoutMs })
    await page.waitForTimeout(200)
    await page.setViewportSize({ width: 390, height: 844 })
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    record('Mobile layout has no horizontal overflow', !mobileOverflow, '390 × 844')
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'share', { configurable: true, value: async (data) => { window.__yetipureShareCapture.native = data } })
    })
    const mobileShare = page.getByTestId('share-button').first()
    await mobileShare.click()
    await page.waitForFunction(() => Boolean(window.__yetipureShareCapture?.native?.url), undefined, { timeout: timeoutMs })
    const nativeShare = await page.evaluate(() => window.__yetipureShareCapture?.native)
    record('Mobile share invokes the native share sheet', Boolean(nativeShare?.url), nativeShare?.url ? 'native share received an act URL' : 'native share was not called')
    await page.reload({ waitUntil: 'domcontentloaded', timeout: timeoutMs })
    await page.waitForFunction(() => document.querySelectorAll('.feed-photo').length >= 10, undefined, { timeout: timeoutMs })
    await page.locator('.feed-photo').evaluateAll((images) => images.forEach((image) => { image.loading = 'eager' }))
    await page.waitForFunction(() => [...document.querySelectorAll('.feed-photo')].every((image) => image.complete && image.naturalWidth > 0), undefined, { timeout: 20_000 })
    await page.screenshot({ path: '.test-artifacts/yetipure-mobile.png', fullPage: true })
    record('Desktop and mobile screenshots captured', true, '.test-artifacts/')

    record('Browser requests have no HTTP errors', badResponses.length === 0, badResponses.length ? badResponses.join(', ') : 'no 4xx/5xx responses')
    record('Browser has no failed network requests', failedRequests.length === 0, failedRequests.length ? `${failedRequests.length} failed requests` : 'all requests completed')
    record('Browser console is clean', consoleErrors.length === 0, consoleErrors.length ? `${consoleErrors.length} errors` : 'no errors')
  } catch (error) {
    record('Headless browser interaction audit', false, safeMessage(error))
  } finally {
    if (browserCommentBody) {
      const result = await actions.removeUiComment?.(browserCommentBody)
      record('Temporary public reply cleaned after browser exit', !result?.error, result?.error ? safeMessage(result.error) : 'reply removed')
    }
    if (browserActCaption) {
      const result = await actions.removeUiAct?.(browserActCaption)
      record('Temporary community post cleaned after browser exit', !result?.error, result?.error ? safeMessage(result.error) : 'post and photo removed')
    }
    await browser.close()
  }
}

async function verifyBackend(env) {
  const supabaseUrl = env.VITE_SUPABASE_URL
  const anonKey = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY
  if (!supabaseUrl || !anonKey) {
    record('Live Supabase checks', false, 'VITE_SUPABASE_URL or publishable key missing from .env.local')
    return null
  }

  const anon = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const adminKey = env.SUPABASE_SERVICE_ROLE_KEY
  const admin = adminKey ? createClient(supabaseUrl, adminKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null
  let channel
  let tempPath
  let temporaryCommentId
  let commentChannel
  let actChannel
  let cleanupPassed = true
  let restoreUpvote
  let expectedQaUpvotes = 0
  let verifiedActs = []
  let verifiedComments = []
  let verifiedAllActs = []
  let testActId

  try {
    const { data: acts, error: actsError, count } = await anon.from('purity_acts')
      .select('id, author_name, author_color, category, caption, location, image_url, upvotes, source_lang, translations, created_at', { count: 'exact' })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(100)
    if (actsError) throw actsError
    const total = count ?? acts?.length ?? 0
    record('Live feed contains Manta community acts', total >= mantaHandles.length, `${total} acts`)
    if (!acts?.length) throw new Error('No feed rows are available for image checks')
    verifiedAllActs = acts
    const actsByHandle = new Map()
    for (const act of acts) {
      if (mantaHandles.includes(act.author_name)) actsByHandle.set(act.author_name, [...(actsByHandle.get(act.author_name) ?? []), act])
    }
    const missingHandles = mantaHandles.filter((handle) => !actsByHandle.has(handle))
    const duplicateHandles = [...actsByHandle.entries()].filter(([, rows]) => rows.length !== 1).map(([handle]) => handle)
    verifiedActs = mantaHandles.flatMap((handle) => actsByHandle.get(handle) ?? [])
    record('Exactly ten expected Manta posts are live', verifiedActs.length === 10 && missingHandles.length === 0 && duplicateHandles.length === 0,
      `${verifiedActs.length}/10; missing=${missingHandles.length}; duplicate handles=${duplicateHandles.length}`)
    const completeActTranslations = verifiedActs.filter((act) => ['es', 'en', 'fr', 'pt'].every((locale) => typeof act.translations?.[locale] === 'string' && act.translations[locale].trim())).length
    record('Every Manta post has four translations', completeActTranslations === 10, `${completeActTranslations}/10 complete maps`)
    const actIds = verifiedActs.map((act) => act.id)
    if (actIds.length !== 10) throw new Error('Expected exactly ten Manta post IDs before checking comments')
    testActId = verifiedActs[0].id
    const { data: comments, error: commentsError } = await anon.from('purity_comments')
      .select('id, act_id, author_name, author_color, body, source_lang, translations, created_at')
      .in('act_id', actIds)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
    if (commentsError) throw commentsError
    verifiedComments = comments ?? []
    const commentsByAct = new Map()
    for (const comment of comments ?? []) commentsByAct.set(comment.act_id, (commentsByAct.get(comment.act_id) ?? 0) + 1)
    const actsWithReplies = actIds.filter((id) => (commentsByAct.get(id) ?? 0) >= 2).length
    record('All ten Manta posts have community replies', actsWithReplies === 10, `${comments?.length ?? 0} replies across ${actsWithReplies}/10 posts`)
    const completeCommentTranslations = (comments ?? []).filter((comment) => ['es', 'en', 'fr', 'pt'].every((locale) => typeof comment.translations?.[locale] === 'string' && comment.translations[locale].trim())).length
    record('Every Manta comment has four translations', completeCommentTranslations === (comments?.length ?? 0) && (comments?.length ?? 0) > 0, `${completeCommentTranslations}/${comments?.length ?? 0} complete maps`)

    if (!admin) throw new Error('SUPABASE_SERVICE_ROLE_KEY missing from .env.local; safe cleanup is unavailable')
    restoreUpvote = async () => {
      const testAct = verifiedActs.find((act) => act.id === testActId)
      if (!testAct) return { error: new Error('The Manta upvote target is no longer available') }
      const { data: current, error: readError } = await admin.from('purity_acts').select('upvotes').eq('id', testActId).maybeSingle()
      if (readError) return { error: readError }
      if (!current) return { error: new Error('The Manta upvote target was removed during QA') }
      if (Number(current.upvotes) === Number(testAct.upvotes)) {
        expectedQaUpvotes = 0
        return { error: null }
      }
      const expectedCount = Number(testAct.upvotes) + expectedQaUpvotes
      if (expectedQaUpvotes === 0 || Number(current.upvotes) !== expectedCount) {
        return { error: new Error('The vote count changed during QA; preserving the concurrent votes') }
      }
      const { data: restored, error } = await admin.from('purity_acts')
        .update({ upvotes: testAct.upvotes })
        .eq('id', testActId)
        .eq('upvotes', expectedCount)
        .select('id')
        .maybeSingle()
      if (error) return { error }
      if (restored) expectedQaUpvotes = 0
      return restored ? { error: null } : { error: new Error('The vote count changed while QA was restoring it') }
    }

    const imageResults = await Promise.all(verifiedActs.map(async (act) => {
      try {
        const response = await fetch(act.image_url, { method: 'HEAD', signal: AbortSignal.timeout(timeoutMs) })
        return response.ok && response.headers.get('content-type')?.startsWith('image/')
      } catch { return false }
    }))
    const healthy = imageResults.filter(Boolean).length
    record('All ten Manta photo URLs return HTTP 200 image content', healthy === 10, `${healthy}/10 URLs healthy`)

    tempPath = `verification/${crypto.randomUUID()}.png`
    const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jzXcAAAAASUVORK5CYII=', 'base64'))
    const upload = await anon.storage.from('purity-photos').upload(tempPath, png, { contentType: 'image/png', upsert: false })
    if (upload.error) throw upload.error
    record('Anonymous Storage upload works', true, 'temporary PNG uploaded')

    const publicUrl = anon.storage.from('purity-photos').getPublicUrl(tempPath).data.publicUrl
    const publicImage = await fetch(publicUrl, { signal: AbortSignal.timeout(timeoutMs) })
    if (!publicImage.ok) throw new Error(`New public photo URL returned HTTP ${publicImage.status}`)
    record('Uploaded photo is publicly served', true, `HTTP ${publicImage.status}`)

    let resolveUpdate
    const updateEvent = new Promise((resolve) => { resolveUpdate = resolve })
    let resolveSubscribed
    let rejectSubscribed
    const subscribed = new Promise((resolve, reject) => { resolveSubscribed = resolve; rejectSubscribed = reject })
    actChannel = anon.channel(`purity-update-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'purity_acts', filter: `id=eq.${testActId}` }, resolveUpdate)
      .subscribe((status, error) => {
        if (status === 'SUBSCRIBED') resolveSubscribed()
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') rejectSubscribed(new Error(`Realtime ${status}${error?.message ? `: ${error.message}` : ''}`))
      })
    await withTimeout(subscribed, 'Realtime subscription')
    await new Promise((resolve) => setTimeout(resolve, 300))
    const testAct = verifiedActs.find((act) => act.id === testActId)
    const { data: nextCount, error: rpcError } = await anon.rpc('increment_purity_upvote', { act_id: testActId })
    if (rpcError) throw rpcError
    expectedQaUpvotes = 1
    if (Number(nextCount) !== Number(testAct.upvotes) + 1) throw new Error('Upvote RPC returned an unexpected count')
    record('Atomic upvote RPC increments the count', true, `count ${nextCount}`)
    const event = await withTimeout(updateEvent, 'Realtime update event')
    if (event?.error) throw event.error
    record('Realtime delivers the upvote UPDATE', event?.new?.id === testActId, 'matching row update received')

    let resolveComment
    const commentEvent = new Promise((resolve) => { resolveComment = resolve })
    let resolveCommentSubscribed
    let rejectCommentSubscribed
    const commentSubscribed = new Promise((resolve, reject) => { resolveCommentSubscribed = resolve; rejectCommentSubscribed = reject })
    commentChannel = anon.channel(`purity-comment-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'purity_comments', filter: `act_id=eq.${testActId}` }, resolveComment)
      .subscribe((status, error) => {
        if (status === 'SUBSCRIBED') resolveCommentSubscribed()
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') rejectCommentSubscribed(new Error(`Comment Realtime ${status}${error?.message ? `: ${error.message}` : ''}`))
      })
    await withTimeout(commentSubscribed, 'Comment Realtime subscription')
    const commentBody = `Qué linda se ve la costa hoy 🌊 ${crypto.randomUUID().slice(0, 8)}`
    const { data: insertedComment, error: commentInsertError } = await anon.from('purity_comments').insert({
      act_id: testActId, author_name: 'BrisaDelMar#24', author_color: '#A5F3FC', body: commentBody,
      source_lang: 'es', translations: { es: commentBody },
    }).select('id').single()
    if (commentInsertError) throw commentInsertError
    temporaryCommentId = insertedComment.id
    const commentUpdate = await withTimeout(commentEvent, 'Realtime comment event')
    record('Realtime delivers a new community reply', commentUpdate?.new?.id === temporaryCommentId, 'matching reply received')
    const deleteComment = await admin.from('purity_comments').delete().eq('id', temporaryCommentId)
    if (deleteComment.error) throw deleteComment.error
    temporaryCommentId = undefined
    record('Temporary Realtime reply removed', true, 'public feed restored')
  } catch (error) {
    record('Live Supabase verification', false, safeMessage(error))
  } finally {
    if (actChannel) await anon.removeChannel(actChannel).catch(() => {})
    if (commentChannel) await anon.removeChannel(commentChannel).catch(() => {})
    if (admin && temporaryCommentId) {
      const result = await admin.from('purity_comments').delete().eq('id', temporaryCommentId)
      if (result.error) { cleanupPassed = false; console.error(`Cleanup warning: could not remove temporary reply (${safeMessage(result.error)})`) }
    }
    if (admin && restoreUpvote) {
      const result = await restoreUpvote()
      if (result.error) { cleanupPassed = false; console.error(`Cleanup warning: could not restore original count (${safeMessage(result.error)})`) }
    }
    if (admin && tempPath) {
      const result = await admin.storage.from('purity-photos').remove([tempPath])
      if (result.error) { cleanupPassed = false; console.error(`Cleanup warning: could not remove temporary photo (${safeMessage(result.error)})`) }
    }
    record('Temporary test data cleaned up', cleanupPassed, cleanupPassed ? 'complete' : 'manual cleanup may be needed')
  }
  return {
    restoreUpvote,
    expectUiUpvote: () => { expectedQaUpvotes += 1 },
    acts: verifiedActs,
    allActs: verifiedAllActs,
    comments: verifiedComments,
    testActId,
    anon,
    admin,
  }
}

async function waitForTranslations(client, table, field, value, actId) {
  if (!client) return null
  let latest = null
  for (let attempt = 0; attempt < 12; attempt += 1) {
    let query = client.from(table).select('id, source_lang, translations').eq(field, value)
    if (actId) query = query.eq('act_id', actId)
    const { data, error } = await query.order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (!error && data) {
      latest = data
      if (['es', 'en', 'fr', 'pt'].every((locale) => typeof data.translations?.[locale] === 'string' && data.translations[locale].trim())) return data
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 850))
  }
  return latest
}

async function removeTemporaryAct(client, caption) {
  if (!client) return { error: new Error('Safe cleanup client unavailable') }
  const { data: act, error: lookupError } = await client.from('purity_acts')
    .select('id, image_url')
    .eq('caption', caption)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (lookupError) return { error: lookupError }
  if (!act) return { error: new Error('The temporary post could not be found for cleanup') }
  const { error: deleteError } = await client.from('purity_acts').delete().eq('id', act.id)
  if (deleteError) return { error: deleteError }
  try {
    const path = decodeURIComponent(new URL(act.image_url).pathname.split('/purity-photos/').pop() ?? '')
    if (!path) return { error: new Error('The uploaded photo path could not be parsed') }
    const { error: storageError } = await client.storage.from('purity-photos').remove([path])
    return { error: storageError ?? null }
  } catch (error) {
    return { error }
  }
}

const env = await loadLocalEnv()
const backend = await verifyBackend(env)
const adminKey = env.SUPABASE_SERVICE_ROLE_KEY
const admin = adminKey && env.VITE_SUPABASE_URL
  ? createClient(env.VITE_SUPABASE_URL, adminKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null
const firstAct = backend?.testActId
await verifyFrontend({
  ...backend,
  removeUiComment: async (body) => admin && firstAct
    ? admin.from('purity_comments').delete().eq('act_id', firstAct).eq('body', body)
    : { error: new Error('Safe cleanup client unavailable') },
  waitForCommentTranslations: (body) => waitForTranslations(admin, 'purity_comments', 'body', body, firstAct),
  waitForActTranslations: (caption) => waitForTranslations(admin, 'purity_acts', 'caption', caption),
  removeUiAct: (caption) => removeTemporaryAct(admin, caption),
})
const failed = report.filter((item) => !item.passed)
console.error(`\n${report.length - failed.length}/${report.length} checks passed`)
process.exit(failed.length ? 1 : 0)
