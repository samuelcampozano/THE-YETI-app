import { readFile } from 'node:fs/promises'

function normalizeKey(key) {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function parseEnv(source) {
  return new Map(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    const value = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted)
    return [[normalizeKey(match[1]), value]]
  }))
}

const [privateEnv, localEnv] = await Promise.all([
  readFile('.env', 'utf8').then(parseEnv),
  readFile('.env.local', 'utf8').then(parseEnv),
])
const accessToken = privateEnv.get('supabaseaccesstoken')
const supabaseUrl = localEnv.get('vitesupabaseurl')
if (!accessToken || !supabaseUrl) throw new Error('Supabase auth configuration is missing from the local environment files.')

const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
const configuration = {
  site_url: 'https://samuelcampozano.github.io/THE-YETI-app/',
  uri_allow_list: 'https://samuelcampozano.github.io/THE-YETI-app/**,http://localhost:5173/**,http://127.0.0.1:5173/**',
  external_email_enabled: true,
  mailer_autoconfirm: true,
  password_min_length: 8,
}

const response = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/config/auth`, {
  method: 'PATCH',
  headers: {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(configuration),
  signal: AbortSignal.timeout(20_000),
})
if (!response.ok) throw new Error(`Supabase auth configuration failed with HTTP ${response.status}.`)
await response.body?.cancel()
console.log(`auth_config_http=${response.status}; applied_keys=${Object.keys(configuration).join(',')}`)
