import { readFile } from 'node:fs/promises'

function parseEnv(source) {
  return new Map(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    const value = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted)
    return [[match[1].toLowerCase().replace(/[^a-z0-9]/g, ''), value]]
  }))
}

const [privateEnv, localEnv, query] = await Promise.all([
  readFile('.env', 'utf8').then(parseEnv),
  readFile('.env.local', 'utf8').then(parseEnv),
  readFile('supabase/auth_quotas_migration.sql', 'utf8'),
])
const accessToken = privateEnv.get('supabaseaccesstoken')
const supabaseUrl = localEnv.get('vitesupabaseurl')
if (!accessToken || !supabaseUrl) throw new Error('Required local Supabase settings are missing.')
const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
const response = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query }),
  signal: AbortSignal.timeout(60_000),
})
const body = await response.text()
if (!response.ok) throw new Error(`Auth and quota migration failed with HTTP ${response.status}: ${body.slice(0, 1200)}`)
console.log(`auth_quota_migration_http=${response.status}; project=${projectRef}`)
