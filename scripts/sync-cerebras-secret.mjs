import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const envNames = (key) => key.toLowerCase().replace(/[^a-z0-9]/g, '')

function parseEnv(source) {
  return new Map(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    const value = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted)
    return [[envNames(match[1]), value]]
  }))
}

const [privateEnv, localEnv] = await Promise.all([
  readFile(resolve(root, '.env'), 'utf8').then(parseEnv),
  readFile(resolve(root, '.env.local'), 'utf8').then(parseEnv),
])
const managementToken = privateEnv.get('supabaseaccesstoken')
const cerebrasKey = privateEnv.get('cerebrasapikey')
const supabaseUrl = localEnv.get('vitesupabaseurl')
if (!managementToken || !cerebrasKey || !supabaseUrl) {
  throw new Error('Required Supabase and Cerebras settings are missing from the local environment files.')
}

const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
const secretResponse = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/secrets`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${managementToken}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify([{ name: 'CEREBRAS_API_KEY', value: cerebrasKey }]),
  signal: AbortSignal.timeout(20_000),
})
if (!secretResponse.ok) {
  throw new Error(`Supabase Edge Function secret sync failed with HTTP ${secretResponse.status}.`)
}
console.log(`secret_sync_http_status=${secretResponse.status}`)

const scratch = await mkdtemp(resolve(tmpdir(), 'yeti-cerebras-smoke-'))
try {
  const imagePath = resolve(scratch, 'thumbnail.jpg')
  execFileSync('magick', ['-size', '64x64', 'xc:#8fd7f4', '-strip', '-quality', '45', imagePath], { stdio: 'ignore' })
  const image = await readFile(imagePath)
  const imageDataUri = `data:image/jpeg;base64,${image.toString('base64')}`
  const smokeSchema = {
    type: 'object',
    properties: { accepted: { type: 'boolean' } },
    required: ['accepted'],
    additionalProperties: false,
  }

  async function smoke(label, model, reasoningEffort, content) {
    const startedAt = performance.now()
    const response = await fetch('https://api.cerebras.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cerebrasKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        reasoning_effort: reasoningEffort,
        max_tokens: 48,
        temperature: 0,
        messages: [{ role: 'user', content }],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'smoke_result', strict: true, schema: smokeSchema },
        },
      }),
      signal: AbortSignal.timeout(20_000),
    })
    const latencyMs = Math.round(performance.now() - startedAt)
    let result
    try { result = await response.json() } catch { result = null }
    if (!response.ok) throw new Error(`${label} Cerebras smoke failed with HTTP ${response.status}.`)
    const parsed = result?.choices?.[0]?.message?.content
    if (typeof parsed !== 'string' || !parsed.trim()) throw new Error(`${label} Cerebras smoke returned an empty completion.`)
    const usage = result?.usage ?? {}
    console.log(`${label} http_status=${response.status} latency_ms=${latencyMs} prompt_tokens=${usage.prompt_tokens ?? 0} completion_tokens=${usage.completion_tokens ?? 0}`)
  }

  await smoke('vision', 'qwen-3.8-27b', 'none', [
    { type: 'text', text: 'Return accepted=true when the image is visible.' },
    { type: 'image_url', image_url: { url: imageDataUri } },
  ])
  await smoke('text', 'gpt-oss-120b', 'low', 'Return accepted=true.')
} finally {
  await rm(scratch, { recursive: true, force: true })
}
