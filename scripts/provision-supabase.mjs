import { chmod, readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { generateEphemeralPassphrase } from './_lib/random-credential.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const apiBase = 'https://api.supabase.com/v1'
const projectName = 'yetipure-live'
const targetRegion = 'us-east-1'

function parseEnv(source) {
  return Object.fromEntries(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    let value = match[2]
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    return [[match[1], value]]
  }))
}

const env = parseEnv(await readFile(resolve(root, '.env'), 'utf8'))
const token = env.SUPABASE_ACCESS_TOKEN
if (!token) throw new Error('SUPABASE_ACCESS_TOKEN is missing from .env')

async function management(path, options = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) {
    const message = `Supabase Management API request failed (${response.status}) at ${path}`
    await response.arrayBuffer().catch(() => undefined)
    throw new Error(message)
  }
  if (response.status === 204) return null
  return response.json()
}

const organizations = await management('/organizations')
const organization = organizations.find((entry) => entry.name === 'EduPredictor')
if (!organization) throw new Error('The EduPredictor organization was not found.')

let projects = await management('/projects')
let project = projects.find((entry) => entry.name === projectName && entry.organization_id === organization.id)
if (!project) {
  const databasePassword = generateEphemeralPassphrase(48)
  try {
    project = await management('/projects', {
      method: 'POST',
      body: JSON.stringify({
        organization_id: organization.id,
        name: projectName,
        region: targetRegion,
        db_pass: databasePassword,
        plan: 'free',
      }),
    })
  } catch (error) {
    // A concurrent run may have created this exact project. Never fall back to a different project.
    projects = await management('/projects')
    project = projects.find((entry) => entry.name === projectName && entry.organization_id === organization.id)
    if (!project) throw error
  }
}

if (!project?.id) throw new Error('Supabase did not return a project reference for yetipure-live.')
const projectRef = project.id
console.log(`Using the dedicated ${projectName} project (${projectRef}) in ${project.region ?? targetRegion}.`)

if (project.status !== 'ACTIVE_HEALTHY') {
  const deadline = Date.now() + 15 * 60_000
  let status = project.status
  while (Date.now() < deadline) {
    await delay(10_000)
    const current = await management(`/projects/${projectRef}`)
    status = current.status
    if (status === 'ACTIVE_HEALTHY') {
      project = current
      break
    }
    if (['INACTIVE', 'DELETING', 'DELETED', 'RESTORING'].includes(status)) {
      throw new Error(`The dedicated project entered an unusable status: ${status}`)
    }
  }
  if (status !== 'ACTIVE_HEALTHY') throw new Error(`Project startup timed out (last status: ${status}).`)
}

const schema = await readFile(resolve(root, 'supabase/schema.sql'), 'utf8')
await management(`/projects/${projectRef}/database/query`, {
  method: 'POST',
  body: JSON.stringify({ query: schema }),
})

const keys = await management(`/projects/${projectRef}/api-keys?reveal=true`)
const publishable = keys.find((key) => key.type === 'publishable' || key.name === 'publishable')
  ?? keys.find((key) => key.name === 'anon' || key.type === 'anon')
const serviceRole = keys.find((key) => key.type === 'secret' || key.name === 'service_role')
if (!publishable?.api_key && !publishable?.key) throw new Error('No publishable or anon API key was returned.')
if (!serviceRole?.api_key && !serviceRole?.key) throw new Error('No server-side key was returned for cleanup verification.')

const envLocalPath = resolve(root, '.env.local')
let localValues = {}
try { localValues = parseEnv(await readFile(envLocalPath, 'utf8')) } catch { /* first provisioning run */ }
localValues.VITE_SUPABASE_URL = `https://${projectRef}.supabase.co`
localValues.VITE_SUPABASE_PUBLISHABLE_KEY = publishable.api_key ?? publishable.key
localValues.SUPABASE_SERVICE_ROLE_KEY = serviceRole.api_key ?? serviceRole.key
localValues.SUPABASE_PROJECT_REF = projectRef
await writeFile(envLocalPath, `${Object.entries(localValues).map(([key, value]) => `${key}=${value}`).join('\n')}\n`, { mode: 0o600 })
await chmod(envLocalPath, 0o600)
console.log(`Provisioned database, Storage bucket, and Realtime schema for ${projectRef}. Keys were written only to ignored .env.local.`)
