import { execFileSync } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { resolve, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const apiBase = 'https://api.github.com'
const owner = 'samuelcampozano'
const repository = 'THE-YETI-app'
const siteUrl = `https://${owner}.github.io/${repository}/`
const pollIntervalMs = 8000
const maxWaitMs = Number(process.env.YETIPURE_PAGES_TIMEOUT_MS ?? 360_000)
const githubRetryLimit = 3
const githubRetryBaseMs = 350

function parseEnv(source) {
  const values = new Map()
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(.*?)\s*$/)
    if (!match) continue
    let value = match[2]
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    values.set(match[1], value)
  }
  return values
}

async function readEnvFile(path) {
  return parseEnv(await readFile(resolve(root, path), 'utf8'))
}

const privateValues = await readEnvFile('.env')
const githubTokenEntry = [...privateValues.entries()].find(([key]) => key.toLowerCase().replace(/[^a-z0-9]/g, '') === 'githubtoken')
const githubToken = githubTokenEntry?.[1]
if (!githubToken) throw new Error('A GitHub token entry is missing from .env.')

const localValues = await readEnvFile('.env.local')
const supabaseUrl = localValues.get('VITE_SUPABASE_URL')
const publishableKey = localValues.get('VITE_SUPABASE_PUBLISHABLE_KEY') || localValues.get('VITE_SUPABASE_ANON_KEY')
if (!supabaseUrl || !publishableKey) throw new Error('Public Supabase build settings are missing from .env.local.')

class GitHubApiError extends Error {
  constructor(status, method, path) {
    super(`GitHub API returned HTTP ${status} for ${method} ${path}.`)
    this.status = status
  }
}

async function github(path, { method = 'GET', body, allowStatuses = [] } = {}) {
  for (let attempt = 0; attempt <= githubRetryLimit; attempt += 1) {
    try {
      const response = await fetch(`${apiBase}${path}`, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${githubToken}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(30_000),
      })
      if (response.status >= 500 && attempt < githubRetryLimit) {
        await sleep(githubRetryBaseMs * (2 ** attempt))
        continue
      }
      if (!response.ok && !allowStatuses.includes(response.status)) throw new GitHubApiError(response.status, method, path)
      if (response.status === 204 || response.status === 404 || allowStatuses.includes(response.status)) return { status: response.status, data: null }
      const text = await response.text()
      if (!text) return { status: response.status, data: null }
      try { return { status: response.status, data: JSON.parse(text) } } catch { return { status: response.status, data: null } }
    } catch (error) {
      if (error instanceof GitHubApiError || attempt === githubRetryLimit) throw error
      await sleep(githubRetryBaseMs * (2 ** attempt))
    }
  }
  throw new GitHubApiError(0, method, path)
}

async function setRepositoryVariable(name, value) {
  const base = `/repos/${owner}/${repository}/actions/variables`
  const existing = await github(`${base}/${name}`, { allowStatuses: [404] })
  if (existing.status === 404) {
    const created = await github(base, { method: 'POST', body: { name, value }, allowStatuses: [422] })
    if (created.status === 422) {
      const refreshed = await github(`${base}/${name}`)
      if (refreshed.data?.value !== value) await github(`${base}/${name}`, { method: 'PATCH', body: { name, value } })
    }
  } else if (existing.data?.value !== value) {
    await github(`${base}/${name}`, { method: 'PATCH', body: { name, value } })
  }
}

async function setWorkflowPages() {
  const path = `/repos/${owner}/${repository}/pages`
  const current = await github(path, { allowStatuses: [404] })
  if (current.status === 404) {
    await github(path, { method: 'POST', body: { build_type: 'workflow' }, allowStatuses: [409] })
    const refreshed = await github(path, { allowStatuses: [404] })
    if (refreshed.status === 404 || refreshed.data?.build_type !== 'workflow') {
      await github(path, { method: 'PUT', body: { build_type: 'workflow' } })
    }
    return
  }
  if (current.data?.build_type !== 'workflow') {
    await github(path, { method: 'PUT', body: { build_type: 'workflow' } })
  }
}

async function listRuns() {
  const result = await github(`/repos/${owner}/${repository}/actions/workflows/deploy.yml/runs?branch=main&per_page=20`)
  return result.data?.workflow_runs ?? []
}

async function dispatchWorkflow() {
  await github(`/repos/${owner}/${repository}/actions/workflows/deploy.yml/dispatches`, {
    method: 'POST',
    body: { ref: 'main' },
  })
}

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms))

async function waitForWorkflow(headSha, startedAt) {
  const deadline = Date.now() + maxWaitMs
  let dispatchTime = null
  while (Date.now() < deadline) {
    const runs = await listRuns()
    const candidates = runs.filter((run) => run.head_branch === 'main' && (
      run.head_sha === headSha || (dispatchTime && run.event === 'workflow_dispatch' && Date.parse(run.created_at) >= dispatchTime)
    )).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))

    const run = candidates[0]
    if (run?.status === 'completed') {
      if (run.conclusion === 'success') return
      if (!dispatchTime) {
        dispatchTime = Date.now()
        await dispatchWorkflow()
      } else {
        throw new Error(`GitHub Pages workflow completed with ${run.conclusion ?? 'no conclusion'}.`)
      }
    } else if (!run && Date.now() - startedAt > 25_000 && !dispatchTime) {
      dispatchTime = Date.now()
      await dispatchWorkflow()
    }
    await sleep(pollIntervalMs)
  }
  throw new Error('GitHub Pages workflow did not finish before the deployment timeout.')
}

async function verifySite() {
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(siteUrl, { signal: AbortSignal.timeout(15_000) })
      if (response.ok) return
    } catch {
      // Wait for the edge cache to receive the new deployment.
    }
    await sleep(4000)
  }
  throw new Error('The GitHub Pages URL did not return HTTP 200.')
}

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) files.push(...await listFiles(path))
    else if (entry.isFile()) files.push(path)
  }
  return files
}

async function publishFallbackBranch() {
  execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' })
  const distPath = resolve(root, 'dist')
  const files = await listFiles(distPath)
  const entries = await Promise.all(files.map(async (file) => {
    const content = await readFile(file)
    const blob = await github(`/repos/${owner}/${repository}/git/blobs`, {
      method: 'POST',
      body: { content: content.toString('base64'), encoding: 'base64' },
    })
    return {
      path: relative(distPath, file).split(sep).join('/'),
      mode: '100644',
      type: 'blob',
      sha: blob.data.sha,
    }
  }))

  let parentSha
  const previous = await github(`/repos/${owner}/${repository}/git/ref/heads/gh-pages`, { allowStatuses: [404] })
  if (previous.status === 404) {
    const main = await github(`/repos/${owner}/${repository}/git/ref/heads/main`)
    parentSha = main.data.object.sha
  } else {
    parentSha = previous.data.object.sha
  }

  const tree = await github(`/repos/${owner}/${repository}/git/trees`, {
    method: 'POST',
    body: { tree: entries },
  })
  const commit = await github(`/repos/${owner}/${repository}/git/commits`, {
    method: 'POST',
    body: { message: 'Deploy static site to GitHub Pages', tree: tree.data.sha, parents: [parentSha] },
  })

  if (previous.status === 404) {
    await github(`/repos/${owner}/${repository}/git/refs`, {
      method: 'POST',
      body: { ref: 'refs/heads/gh-pages', sha: commit.data.sha },
    })
  } else {
    await github(`/repos/${owner}/${repository}/git/refs/heads/gh-pages`, {
      method: 'PATCH',
      body: { sha: commit.data.sha, force: true },
    })
  }
  await github(`/repos/${owner}/${repository}/pages`, {
    method: 'PUT',
    body: { build_type: 'legacy', source: { branch: 'gh-pages', path: '/' } },
  })
}

async function main() {
  const startedAt = Date.now()
  const headSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  let workflowError
  try {
    await Promise.all([
      setRepositoryVariable('VITE_SUPABASE_URL', supabaseUrl),
      setRepositoryVariable('VITE_SUPABASE_PUBLISHABLE_KEY', publishableKey),
    ])
    await setWorkflowPages()
    console.log('GitHub Pages settings are ready.')
    await waitForWorkflow(headSha, startedAt)
    await verifySite()
    console.log(`GitHub Pages is live at ${siteUrl}`)
    return
  } catch (error) {
    workflowError = error
    console.log('The workflow deployment did not complete; publishing the built site directly.')
  }

  try {
    await publishFallbackBranch()
    await verifySite()
    console.log(`GitHub Pages is live at ${siteUrl}`)
  } catch {
    throw new Error(`GitHub Pages deployment failed. Workflow issue: ${workflowError?.message ?? 'unknown'}`)
  }
}

await main()
