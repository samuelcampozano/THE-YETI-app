import { readFile, stat } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { execFileSync } from 'node:child_process'

const root = process.cwd()
const docs = ['README.md', 'docs/CLAY_HACKATHON_SUBMISSION.md']
const failures = []
let checks = 0
const report = (name, pass, detail = '') => {
  checks += 1
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!pass) failures.push(name)
}

function linksIn(markdown) {
  return [...markdown.matchAll(/!?(?:\[[^\]]*\])\(([^)]+)\)/g)].map((match) => match[1].split(/\s+"/)[0].trim())
}

async function checkPublicUrl(url) {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(18_000) })
  const status = response.status
  await response.body?.cancel()
  return { ok: response.ok, status }
}

const markdown = new Map(await Promise.all(docs.map(async (file) => [file, await readFile(file, 'utf8')])))
let localPass = true
let localCount = 0
for (const file of docs) {
  for (const link of linksIn(markdown.get(file))) {
    if (/^(?:https?:|mailto:|#|data:)/i.test(link)) continue
    const path = link.split('#')[0]
    if (!path) continue
    localCount += 1
    try {
      await stat(resolve(dirname(resolve(root, file)), path))
    } catch {
      localPass = false
    }
  }
}
report('README and CLAY local links resolve', localPass, `${localCount} checked`)

let screenshotPass = true
const screenshotPaths = new Set()
for (const file of docs) {
  for (const link of linksIn(markdown.get(file))) {
    const localPath = resolve(dirname(resolve(root, file)), link.split('#')[0])
    if (/\.png$/i.test(link) && localPath.includes('/docs/screenshots/')) screenshotPaths.add(localPath)
  }
}
for (const path of screenshotPaths) {
  try {
    const image = await readFile(path)
    const pngSignature = image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    screenshotPass &&= pngSignature && image.length > 100
  } catch {
    screenshotPass = false
  }
}
report('Embedded documentation screenshots exist and are valid PNG files', screenshotPass && screenshotPaths.size >= 3, `${screenshotPaths.size} screenshots`)

const config = await readFile('src/lib/suiConfig.ts', 'utf8')
const packageId = config.match(/export\s+const\s+PACKAGE_ID\s*=\s*['"]([^'"]+)/)?.[1]
const registryId = config.match(/export\s+const\s+PURITY_REGISTRY_ID\s*=\s*['"]([^'"]+)/)?.[1]
const placeholderPass = ![...markdown.values()].some((text) => /\b(?:TODO|TBD)\b/i.test(text))
report('Submission documents contain no TODO or TBD placeholders', placeholderPass)
report('CLAY package and registry IDs match source configuration', Boolean(packageId && registryId)
  && markdown.get('docs/CLAY_HACKATHON_SUBMISSION.md').includes(packageId)
  && markdown.get('docs/CLAY_HACKATHON_SUBMISSION.md').includes(registryId))

let secretPass = false
try {
  execFileSync('npm', ['run', 'check:secrets'], { stdio: 'ignore', timeout: 60_000 })
  secretPass = true
} catch { /* The repository hygiene check emits its own CI details. */ }
report('Tracked project files pass secret hygiene', secretPass)

const sampleBlobId = markdown.get('docs/CLAY_HACKATHON_SUBMISSION.md').match(/\|\s*`[^`]+`\s*\|\s*`([A-Za-z0-9_-]{35,})`\s*\|/)?.[1]
const sampleBlob = sampleBlobId ? `https://aggregator.walrus-testnet.walrus.space/v1/blobs/${sampleBlobId}` : null
const sampleTx = markdown.get('docs/CLAY_HACKATHON_SUBMISSION.md').match(/https:\/\/suiscan\.xyz\/testnet\/tx\/[A-Za-z0-9]+/)?.[0]
const publicUrls = [
  ['Live app', 'https://samuelcampozano.github.io/THE-YETI-app/'],
  ['Guided tour', 'https://samuelcampozano.github.io/THE-YETI-app/?tour=1'],
  ['OG image', 'https://samuelcampozano.github.io/THE-YETI-app/og-card.png'],
  ['Service worker', 'https://samuelcampozano.github.io/THE-YETI-app/sw.js'],
  ['Walrus logo proof', 'https://aggregator.walrus-testnet.walrus.space/v1/blobs/qz6-o40ZUOVZ3WzCMa-gZc1UgqnzNDjesxHXO43lkDk'],
  ['Sample Walrus proof', sampleBlob],
  ['Sui package explorer', packageId ? `https://suiscan.xyz/testnet/package/${packageId}` : null],
  ['Sui registry explorer', registryId ? `https://suiscan.xyz/testnet/object/${registryId}` : null],
  ['Sample Sui transaction', sampleTx],
].filter((entry) => typeof entry[1] === 'string')

for (const [label, url] of publicUrls) {
  try {
    const result = await checkPublicUrl(url)
    report(`${label} responds successfully`, result.ok, `HTTP ${result.status}`)
  } catch (error) {
    report(`${label} responds successfully`, false, error instanceof Error ? error.name : 'request failed')
  }
}

console.log(`RESULT ${checks - failures.length}/${checks} documentation checks passed`)
if (failures.length) process.exitCode = 1
