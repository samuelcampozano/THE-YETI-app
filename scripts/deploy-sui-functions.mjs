import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

function parseEnv(source) {
  return new Map(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    const value = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted)
    return [[match[1].toLowerCase().replace(/[^a-z0-9]/g, ''), value]]
  }))
}

const [privateEnv, localEnv] = await Promise.all([
  readFile('.env', 'utf8').then(parseEnv),
  readFile('.env.local', 'utf8').then(parseEnv),
])
const accessToken = privateEnv.get('supabaseaccesstoken')
const supabaseUrl = localEnv.get('vitesupabaseurl')
if (!accessToken || !supabaseUrl) throw new Error('Required local Supabase settings are missing.')
const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
const functions = ['sui-wallet-challenge', 'sui-wallet-link', 'sui-record-anchor', 'publish-purity-act']

try {
  await execFileAsync('npx', [
    '--yes', 'supabase', '--yes', 'functions', 'deploy', ...functions,
    `--remote=${projectRef}`, '--no-verify-jwt', '--use-api',
  ], {
    env: { ...process.env, SUPABASE_ACCESS_TOKEN: accessToken },
    maxBuffer: 8 * 1024 * 1024,
    timeout: 180_000,
  })
} catch (error) {
  const details = String(error.stderr || error.stdout || '').replaceAll(accessToken, '[redacted]')
  throw new Error(`Sui Edge Function deployment failed: ${details.slice(0, 1800)}`)
}
console.log(`edge_functions_deployed=${functions.join(',')}; jwt_verification=handler_enforced`)
