import { mkdir, readFile } from 'node:fs/promises'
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

async function verifyFrontend(resetUpvote) {
  const baseUrl = (process.env.YETIPURE_URL || 'http://127.0.0.1:5173').replace(/\/$/, '')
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
  try {
    browser = await chromium.launch({ headless: true })
  } catch (error) {
    record('Headless browser audit', false, `Chromium is unavailable: ${safeMessage(error)}`)
    return
  }

  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
    page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()) })
    page.on('pageerror', (error) => consoleErrors.push(error.message))
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs })
    await page.waitForFunction(() => document.querySelectorAll('.feed-photo').length >= 6, undefined, { timeout: timeoutMs })
    await page.locator('.feed-photo').evaluateAll((images) => images.forEach((image) => { image.loading = 'eager' }))
    await page.waitForFunction(() => [...document.querySelectorAll('.feed-photo')].every((image) => image.complete && image.naturalWidth > 0), undefined, { timeout: 20_000 })
    await page.locator('body').evaluate((body) => body.scrollTo(0, body.scrollHeight))
    await page.waitForTimeout(400)
    await mkdir('.test-artifacts', { recursive: true })
    await page.screenshot({ path: '.test-artifacts/yetipure-desktop.png', fullPage: true })

    const imageResults = await page.locator('img').evaluateAll((images) => images.map((image) => ({ src: image.currentSrc || image.src, ok: image.complete && image.naturalWidth > 0 })))
    brokenImages.push(...imageResults.filter((image) => !image.ok).map((image) => image.src))
    record('Frontend images load', brokenImages.length === 0, `${imageResults.length} checked`)

    const bodyText = (await page.locator('body').innerText()).toLowerCase()
    const banned = [
      'esto lo ven los clientes', 'vista previa', 'demo mode', 'sample data', 'mock', 'test post',
      'powered by supabase', 'connect your backend', 'admin view', 'lorem ipsum',
      'welcome to our revolutionary platform', 'seamless experience', 'unlock the power of',
      'empowering communities', 'next-gen',
    ]
    const leaks = banned.filter((phrase) => bodyText.includes(phrase))
    record('Visible copy avoids banned meta text', leaks.length === 0, leaks.length ? leaks.join(', ') : 'clean')

    const enButton = page.getByRole('button', { name: /^EN$/i }).first()
    if (await enButton.count()) {
      await enButton.click()
      await page.waitForTimeout(250)
      const englishText = (await page.locator('body').innerText()).toLowerCase()
      const englishVisible = englishText.includes('global purity') || englishText.includes('stay pure') || englishText.includes('top yetis')
      record('Language switch updates the UI', englishVisible, 'English switch')
    } else {
      record('Language switch updates the UI', false, 'EN language pill not found')
    }

    const localeSamples = { ES: 'pureza global', FR: 'pureté mondiale', PT: 'pureza global' }
    let localePasses = 0
    for (const [code, sample] of Object.entries(localeSamples)) {
      const button = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') }).first()
      if (!(await button.count())) continue
      await button.click()
      await page.waitForTimeout(150)
      if ((await page.locator('body').innerText()).toLowerCase().includes(sample)) localePasses += 1
    }
    record('All four language pills translate the UI', localePasses === 3, `${localePasses}/3 non-English locales`)

    await enButton.click()
    const purityButton = page.getByRole('button', { name: /stay pure/i }).first()
    if (await purityButton.count()) {
      await purityButton.click()
      await page.waitForTimeout(1200)
      const pressed = await page.locator('.pure-button').first().getAttribute('aria-pressed')
      record('Stay Pure reaction responds', pressed === 'true', pressed === 'true' ? 'reaction selected' : 'reaction did not select')
      if (resetUpvote && pressed === 'true') {
        const restore = await resetUpvote()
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
    } else {
      record('Composer opens', false, 'Post button not found')
    }

    const closeButton = page.getByRole('button', { name: /close|dismiss/i }).first()
    if (await closeButton.count()) await closeButton.click()
    for (const toastClose of await page.locator('.toast-pill__close').all()) await toastClose.click().catch(() => {})
    await page.waitForTimeout(500)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: '.test-artifacts/yetipure-mobile.png', fullPage: true })
    record('Desktop and mobile screenshots captured', true, '.test-artifacts/')

    record('Browser console is clean', consoleErrors.length === 0, consoleErrors.length ? `${consoleErrors.length} errors` : 'no errors')
  } catch (error) {
    record('Headless browser interaction audit', false, safeMessage(error))
  } finally {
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
  let tempActId
  let cleanupPassed = true
  let restoreUpvote

  try {
    const { data: acts, error: actsError, count } = await anon.from('purity_acts').select('id, image_url, upvotes', { count: 'exact' }).order('created_at', { ascending: false }).limit(50)
    if (actsError) throw actsError
    const total = count ?? acts?.length ?? 0
    record('Live feed has at least six seeded acts', total >= 6, `${total} acts`)
    if (!acts?.length) throw new Error('No feed rows are available for image checks')
    restoreUpvote = async () => {
      if (!admin) return { error: new Error('Admin client unavailable') }
      return admin.from('purity_acts').update({ upvotes: acts[0].upvotes }).eq('id', acts[0].id)
    }

    const imageResults = await Promise.all(acts.map(async (act) => {
      try {
        const response = await fetch(act.image_url, { method: 'HEAD', signal: AbortSignal.timeout(timeoutMs) })
        return response.ok
      } catch { return false }
    }))
    const healthy = imageResults.filter(Boolean).length
    record('Seeded photo URLs return HTTP 200', healthy === imageResults.length, `${healthy}/${imageResults.length} URLs healthy`)

    if (!admin) throw new Error('SUPABASE_SERVICE_ROLE_KEY missing from .env.local; safe cleanup is unavailable')
    tempPath = `verification/${crypto.randomUUID()}.png`
    const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jzXcAAAAASUVORK5CYII=', 'base64'))
    const upload = await anon.storage.from('purity-photos').upload(tempPath, png, { contentType: 'image/png', upsert: false })
    if (upload.error) throw upload.error
    record('Anonymous Storage upload works', true, 'temporary PNG uploaded')

    const publicUrl = anon.storage.from('purity-photos').getPublicUrl(tempPath).data.publicUrl
    const publicImage = await fetch(publicUrl, { signal: AbortSignal.timeout(timeoutMs) })
    if (!publicImage.ok) throw new Error(`New public photo URL returned HTTP ${publicImage.status}`)
    record('Uploaded photo is publicly served', true, `HTTP ${publicImage.status}`)

    const { data: inserted, error: insertError } = await anon.from('purity_acts').insert({
      author_name: 'Verification Yeti', author_color: '#0EA5E9', category: 'good_deed',
      caption: 'A small act keeps the coast bright.', location: 'Manta, EC', image_url: publicUrl,
    }).select('id, upvotes').single()
    if (insertError) throw insertError
    tempActId = inserted.id
    record('Anonymous purity act insert works', true, 'temporary act inserted')

    let resolveUpdate
    const updateEvent = new Promise((resolve) => { resolveUpdate = resolve })
    let resolveSubscribed
    let rejectSubscribed
    const subscribed = new Promise((resolve, reject) => { resolveSubscribed = resolve; rejectSubscribed = reject })
    channel = anon.channel(`verification-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'purity_acts', filter: `id=eq.${tempActId}` }, resolveUpdate)
      .subscribe((status, error) => {
        if (status === 'SUBSCRIBED') resolveSubscribed()
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') rejectSubscribed(new Error(`Realtime ${status}${error?.message ? `: ${error.message}` : ''}`))
      })
    await withTimeout(subscribed, 'Realtime subscription')
    await new Promise((resolve) => setTimeout(resolve, 300))
    const { data: nextCount, error: rpcError } = await anon.rpc('increment_purity_upvote', { act_id: tempActId })
    if (rpcError) throw rpcError
    if (Number(nextCount) !== Number(inserted.upvotes) + 1) throw new Error('Upvote RPC returned an unexpected count')
    record('Atomic upvote RPC increments the count', true, `count ${nextCount}`)
    const event = await withTimeout(updateEvent, 'Realtime update event')
    if (event?.error) throw event.error
    record('Realtime delivers the upvote UPDATE', event?.new?.id === tempActId, 'matching row update received')
  } catch (error) {
    record('Live Supabase verification', false, safeMessage(error))
  } finally {
    if (channel) await anon.removeChannel(channel).catch(() => {})
    if (admin && tempActId) {
      const result = await admin.from('purity_acts').delete().eq('id', tempActId)
      if (result.error) { cleanupPassed = false; console.error(`Cleanup warning: could not remove temporary act (${safeMessage(result.error)})`) }
    }
    if (admin && tempPath) {
      const result = await admin.storage.from('purity-photos').remove([tempPath])
      if (result.error) { cleanupPassed = false; console.error(`Cleanup warning: could not remove temporary photo (${safeMessage(result.error)})`) }
    }
    record('Temporary test data cleaned up', cleanupPassed, cleanupPassed ? 'complete' : 'manual cleanup may be needed')
  }
  return restoreUpvote
}

const env = await loadLocalEnv()
const restoreUpvote = await verifyBackend(env)
await verifyFrontend(restoreUpvote)
const failed = report.filter((item) => !item.passed)
console.error(`\n${report.length - failed.length}/${report.length} checks passed`)
process.exit(failed.length ? 1 : 0)
