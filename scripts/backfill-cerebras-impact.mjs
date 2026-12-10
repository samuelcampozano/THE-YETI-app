import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { createClient } from '@supabase/supabase-js'

const execFileAsync = promisify(execFile)
const locales = ['es', 'en', 'fr', 'pt']
const promptRatePerMillion = 0.99
const completionRatePerMillion = 1.49
const maxDownloadBytes = 8 * 1024 * 1024
const maxThumbnailBytes = 45 * 1024

function normalizedKey(key) {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function parseEnv(source) {
  return new Map(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    const value = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted)
    return [[normalizedKey(match[1]), value]]
  }))
}

const [privateEnv, localEnv] = await Promise.all([
  readFile('.env', 'utf8').then(parseEnv),
  readFile('.env.local', 'utf8').then(parseEnv),
])
const managementToken = privateEnv.get('supabaseaccesstoken')
const cerebrasKey = privateEnv.get('cerebrasapikey')
const supabaseUrl = localEnv.get('vitesupabaseurl')
const serviceRoleKey = localEnv.get('supabaseservicerolekey')
if (!managementToken || !cerebrasKey || !supabaseUrl || !serviceRoleKey) {
  throw new Error('Required Supabase and Cerebras settings are missing from the local environment files.')
}

const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const impactSchema = {
  type: 'object',
  properties: {
    impact_badges: {
      type: 'object',
      properties: Object.fromEntries(locales.map((locale) => [locale, { type: 'string' }])),
      required: locales,
      additionalProperties: false,
    },
  },
  required: ['impact_badges'],
  additionalProperties: false,
}

function isEmptyBadges(value) {
  return !value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length === 0
}

async function readAllActsNeedingBadges() {
  const results = []
  for (let start = 0; ; start += 500) {
    const { data, error } = await supabase.from('purity_acts')
      .select('id, image_url, caption, location, category, ai_verified, impact_badges')
      .or('ai_verified.eq.false,impact_badges.eq.{}')
      .order('id', { ascending: true })
      .range(start, start + 499)
    if (error) throw new Error(`Could not read live purity acts: ${error.code ?? 'database error'}`)
    results.push(...(data ?? []))
    if ((data?.length ?? 0) < 500) break
  }
  return results.filter((act) => act.ai_verified === false || isEmptyBadges(act.impact_badges))
}

async function downloadPhoto(url, outputPath) {
  const parsed = new URL(url)
  const expectedHost = new URL(supabaseUrl).hostname
  if (parsed.protocol !== 'https:' || parsed.hostname !== expectedHost
    || !parsed.pathname.startsWith('/storage/v1/object/public/purity-photos/')) {
    throw new Error('A live act has an image URL outside the expected public photo bucket.')
  }
  const response = await fetch(parsed, { signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`A live act photo returned HTTP ${response.status}.`)
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (!contentType.startsWith('image/')) throw new Error('A live act photo did not return image content.')
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length === 0 || bytes.length > maxDownloadBytes) throw new Error('A live act photo exceeded the download size limit.')
  await writeFile(outputPath, bytes, { flag: 'wx', mode: 0o600 })
}

async function createThumbnail(sourcePath, thumbnailPath) {
  for (const quality of [72, 68, 64, 60, 56, 52]) {
    await execFileAsync('magick', [
      sourcePath,
      '-auto-orient',
      '-resize', '512x512>',
      '-background', 'white',
      '-alpha', 'remove',
      '-alpha', 'off',
      '-strip',
      '-sampling-factor', '4:2:0',
      '-quality', String(quality),
      thumbnailPath,
    ])
    const file = await stat(thumbnailPath)
    if (file.size <= maxThumbnailBytes) {
      const bytes = await readFile(thumbnailPath)
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('The generated Cerebras thumbnail is not JPEG encoded.')
      return bytes
    }
  }
  throw new Error('A 512-pixel impact thumbnail could not be compressed below 45 KB.')
}

const conciseBadges = {
  clean_water: { es: 'Agua cuidada con cariño', en: 'Fresh water, less waste', fr: "De l'eau pour le vivant", pt: 'Água cuidada com carinho' },
  beach_street: { es: 'Una costa más limpia', en: 'A cleaner stretch of coast', fr: 'Un littoral plus propre', pt: 'Uma costa mais limpa' },
  zero_waste: { es: 'Menos residuos cada día', en: 'Less waste, more reuse', fr: 'Réemploi contre le gaspillage', pt: 'Menos lixo, mais cuidado' },
  good_deed: { es: 'Un gesto que cuida', en: 'A caring moment', fr: 'Un geste bienveillant', pt: 'Um gesto de cuidado' },
}

function validateBadges(value, category) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Cerebras returned an invalid impact object.')
  const keys = Object.keys(value).sort()
  if (keys.join(',') !== [...locales].sort().join(',')) throw new Error('Cerebras returned an incomplete locale map.')
  const fallback = conciseBadges[category] ?? conciseBadges.good_deed
  let fallbackCount = 0
  const badges = {}
  for (const locale of locales) {
    const candidate = typeof value[locale] === 'string' ? value[locale].trim() : ''
    const isValid = candidate.length > 0 && candidate.length <= 60 && candidate.split(/\s+/).length <= 5
    badges[locale] = isValid ? candidate : fallback[locale]
    if (!isValid) fallbackCount += 1
  }
  return { badges, fallbackCount }
}

async function callCerebras(act, imageDataUri) {
  const prompt = [
    'Inspect this real community eco-act photo and its caption.',
    'Write one short, truthful impact badge in Spanish, English, French, and Portuguese.',
    'Use at most five words per language. Keep place names and specific objects accurate.',
    'Use a cautious approximate count only when the image or caption supports one.',
    'Never invent a measured quantity. If no reliable count is visible, name the concrete positive action.',
    `Caption: ${act.caption}`,
    `Location: ${act.location || 'not provided'}`,
    'Return only the required JSON object.',
  ].join('\n')

  let lastError
  let totalPromptTokens = 0
  let totalCompletionTokens = 0
  let totalLatencyMs = 0
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const startedAt = performance.now()
    try {
      const attemptPrompt = `${prompt}\nEach of the four badges must be a natural phrase of two to five space-separated words. Count the words before returning the JSON; shorten any longer phrase.`
      const response = await fetch('https://api.cerebras.ai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cerebrasKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'qwen-3.8-27b',
          reasoning_effort: 'none',
          max_tokens: 180,
          temperature: 0,
          messages: [{
            role: 'user',
            content: [
              { type: 'text', text: attemptPrompt },
              { type: 'image_url', image_url: { url: imageDataUri } },
            ],
          }],
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'purity_impact_badges', strict: true, schema: impactSchema },
          },
        }),
        signal: AbortSignal.timeout(15_000),
      })
      const latencyMs = Math.round(performance.now() - startedAt)
      let result
      try { result = await response.json() } catch { result = null }
      if (!response.ok) throw new Error(`Cerebras returned HTTP ${response.status}.`)
      const content = result?.choices?.[0]?.message?.content
      if (typeof content !== 'string' || !content.trim()) throw new Error('Cerebras returned an empty impact response.')
      let parsed
      try { parsed = JSON.parse(content) } catch { throw new Error('Cerebras returned invalid impact JSON.') }
      const usage = result?.usage ?? {}
      totalPromptTokens += Number(usage.prompt_tokens ?? 0)
      totalCompletionTokens += Number(usage.completion_tokens ?? 0)
      totalLatencyMs += latencyMs
      const { badges, fallbackCount } = validateBadges(parsed.impact_badges, act.category)
      return {
        badges,
        fallbackCount,
        promptTokens: totalPromptTokens,
        completionTokens: totalCompletionTokens,
        latencyMs: totalLatencyMs,
      }
    } catch (error) {
      lastError = error
      if (attempt < 2) await new Promise((resolvePromise) => setTimeout(resolvePromise, 500 * (attempt + 1)))
    }
  }
  throw lastError ?? new Error('Cerebras impact request failed.')
}

async function updateImpactBadges(actId, impactBadges) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actId)) {
    throw new Error('A live act has an invalid identifier.')
  }
  const json = JSON.stringify(impactBadges).replaceAll("'", "''")
  const sql = `
    update public.purity_acts
    set impact_badges = '${json}'::jsonb,
        ai_verified = true
    where id = '${actId}'::uuid
      and (ai_verified = false or impact_badges = '{}'::jsonb)
    returning id
  `
  const response = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${managementToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: sql }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`Management API impact update failed with HTTP ${response.status}.`)
  await response.json().catch(() => null)

  const { data, error } = await supabase.from('purity_acts')
    .select('id, impact_badges, ai_verified')
    .eq('id', actId)
    .maybeSingle()
  if (error) throw new Error(`Could not verify impact update for act ${actId}: ${error.code ?? 'database error'}`)
  const keysMatch = data?.impact_badges
    && Object.keys(data.impact_badges).sort().join(',') === [...locales].sort().join(',')
  const valuesMatch = keysMatch && locales.every((locale) => data.impact_badges[locale] === impactBadges[locale])
  if (!data?.ai_verified || !valuesMatch) {
    throw new Error(`Impact update did not persist for act ${actId}.`)
  }
}

const pending = await readAllActsNeedingBadges()
const totals = { updated: 0, fallbackLocales: 0, promptTokens: 0, completionTokens: 0 }

for (const act of pending) {
  const scratch = await mkdtemp(resolve(tmpdir(), 'yeti-impact-'))
  try {
    const sourcePath = resolve(scratch, 'source-image')
    const thumbnailPath = resolve(scratch, 'thumbnail.jpg')
    await downloadPhoto(act.image_url, sourcePath)
    const thumbnail = await createThumbnail(sourcePath, thumbnailPath)
    const result = await callCerebras(act, `data:image/jpeg;base64,${thumbnail.toString('base64')}`)
    await updateImpactBadges(act.id, result.badges)
    totals.updated += 1
    totals.fallbackLocales += result.fallbackCount
    totals.promptTokens += result.promptTokens
    totals.completionTokens += result.completionTokens
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

const estimatedCost = (
  totals.promptTokens * promptRatePerMillion
  + totals.completionTokens * completionRatePerMillion
) / 1_000_000
console.log(
  `Backfill complete: ${totals.updated} acts; concise_fallback_locales=${totals.fallbackLocales}; prompt_tokens=${totals.promptTokens}; `
  + `completion_tokens=${totals.completionTokens}; estimated_cost_usd=${estimatedCost.toFixed(6)}.`,
)
