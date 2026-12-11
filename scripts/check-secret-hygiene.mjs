import { execFileSync } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'

const roots = ['src', 'scripts', 'supabase', '.github', 'docs']
const textExtensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.md', '.yml', '.yaml', '.sql', '.sh', '.toml', '.html', '.css', '.txt'])
const assignments = new RegExp(`(?:pass(?:word|wd)?|api[_-]?key|secret|token)\\s*[:=]\\s*(['\"])` + `[^'\"]{8,}\\1`, 'i')
const patterns = [
  ['GitHub credential', /\bgh[pousr]_[A-Za-z0-9_]{30,}\b/],
  ['Supabase credential', /\bsb_(?:secret|service_role)_[A-Za-z0-9_-]{20,}\b/],
  ['Cerebras credential', /\bcsk-[A-Za-z0-9_-]{20,}\b/],
  ['JWT credential', /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
  ['private key material', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['password-shaped literal', assignments],
]

async function walk(directory) {
  const files = []
  for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await walk(path))
    else if (entry.isFile() && textExtensions.has(extname(entry.name))) files.push(path)
  }
  return files
}

function forbiddenEnvPath(path) {
  const base = path.split('/').at(-1)
  return base === '.env' || base === '.env.local' || /^\.env\..*\.local$/.test(base)
}

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)
const allFiles = new Set(tracked)
for (const root of roots) for (const path of await walk(root)) allFiles.add(path)
for (const path of await walk('dist')) allFiles.add(path)

const findings = []
for (const path of allFiles) {
  if (forbiddenEnvPath(path)) {
    findings.push({ path, line: 1, kind: 'environment secret file' })
    continue
  }
  const content = await readFile(path).catch(() => null)
  if (!content || content.includes(0)) continue
  const source = content.toString('utf8')
  const lines = source.split(/\r?\n/)
  lines.forEach((line, index) => {
    for (const [kind, pattern] of patterns) {
      if (kind === 'password-shaped literal' && !path.startsWith('scripts/')) continue
      if (pattern.test(line)) findings.push({ path, line: index + 1, kind })
    }
  })
}

if (findings.length) {
  console.error(`Secret hygiene check failed: ${findings.length} finding(s).`)
  for (const finding of findings) console.error(`${relative(process.cwd(), finding.path)}:${finding.line}: ${finding.kind}`)
  process.exitCode = 1
} else {
  console.log(`Secret hygiene check passed (${allFiles.size} files scanned).`)
}
