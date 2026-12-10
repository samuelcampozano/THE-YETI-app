import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile, mkdtemp, stat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const execFileAsync = promisify(execFile)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sourceDirectory = resolve(root, '..', 'YETI IMAGES SOCIAL MEDIA')
const projectRef = 'lipokfxcufooeblzfcmy'
const photoLimit = 300 * 1024

function parseEnv(source) {
  const result = {}
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) continue
    const value = match[2]
    result[match[1]] = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))
      ? value.slice(1, -1)
      : value
  }
  return result
}

const env = parseEnv(await readFile(resolve(root, '.env.local'), 'utf8'))
const supabaseUrl = env.VITE_SUPABASE_URL
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY
if (!supabaseUrl || !serviceKey) throw new Error('Live Supabase configuration is missing from .env.local.')
const url = new URL(supabaseUrl)
if (url.hostname !== `${projectRef}.supabase.co` || (env.SUPABASE_PROJECT_REF && env.SUPABASE_PROJECT_REF !== projectRef)) {
  throw new Error('The configured Supabase project does not match the YetiPure live project.')
}

const client = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
const posts = [
  {
    source: '1 BrisaMurcielago#14 .jpeg',
    path: 'manta-community/murcielago-shoreline.jpg',
    author_name: 'BrisaMurcielago#14',
    author_color: '#38BDF8',
    category: 'beach_street',
    caption: 'El Murciélago amaneció con plástico en la orilla. Nos llevamos una bolsa llena.',
    location: 'Playa El Murciélago, Manta',
    upvotes: 31,
    minutesAgo: 8,
  },
  {
    source: 'YetiCostero#88.jpeg',
    path: 'manta-community/malecon-reutilizable.jpg',
    author_name: 'YetiCostero#88',
    author_color: '#34D399',
    category: 'zero_waste',
    caption: 'Botella rellenable y vaso propio para recorrer el malecón.',
    location: 'Malecón Escénico, Manta',
    upvotes: 22,
    minutesAgo: 36,
  },
  {
    source: 'ManabiPuro#51.jpeg',
    path: 'manta-community/mercado-tarqui.jpg',
    author_name: 'ManabiPuro#51',
    author_color: '#818CF8',
    category: 'zero_waste',
    caption: 'Compra del mercado con bolsa de malla. Cero fundas, fruta para todos.',
    location: 'Mercado de Tarqui, Manta',
    upvotes: 18,
    minutesAgo: 92,
  },
  {
    source: 'GlaciarVerde#09.jpeg',
    path: 'manta-community/parque-de-la-madre.jpg',
    author_name: 'GlaciarVerde#09',
    author_color: '#A78BFA',
    category: 'good_deed',
    caption: 'Riego temprano para que este arbolito aguante el sol manabita.',
    location: 'Parque de la Madre, Manta',
    upvotes: 12,
    minutesAgo: 176,
  },
]

async function compressPhoto(source, outputDirectory, slug) {
  const inputPath = resolve(sourceDirectory, source)
  const outputPath = resolve(outputDirectory, `${slug}.jpg`)
  let outputSize = 0
  for (const quality of [78, 74, 70, 66, 62, 58]) {
    await execFileAsync('magick', [inputPath, '-auto-orient', '-resize', '1200x1200>', '-strip', '-sampling-factor', '4:2:0', '-quality', String(quality), outputPath])
    outputSize = (await stat(outputPath)).size
    if (outputSize <= photoLimit) return { path: outputPath, bytes: await readFile(outputPath) }
  }
  throw new Error(`Could not compress ${source} below the photo size limit (${outputSize} bytes).`)
}

const workDirectory = await mkdtemp(resolve(tmpdir(), 'yetipure-manta-'))
const desiredIds = []
try {
  const existingResult = await client.from('purity_acts').select('id, author_name, caption')
  if (existingResult.error) throw new Error(`Could not load current acts: ${existingResult.error.message}`)
  const existingRows = existingResult.data ?? []

  for (const post of posts) {
    const compressed = await compressPhoto(post.source, workDirectory, post.path.split('/').at(-1).replace(/\.jpg$/, ''))
    const upload = await client.storage.from('purity-photos').upload(post.path, compressed.bytes, {
      contentType: 'image/jpeg',
      cacheControl: '31536000',
      upsert: true,
    })
    if (upload.error) throw new Error(`Photo upload failed for ${post.source}: ${upload.error.message}`)

    const publicUrl = client.storage.from('purity-photos').getPublicUrl(post.path).data.publicUrl
    const response = await fetch(publicUrl, { method: 'HEAD', signal: AbortSignal.timeout(20_000) })
    if (!response.ok) throw new Error(`A Manta photo URL returned HTTP ${response.status}.`)

    const createdAt = new Date(Date.now() - post.minutesAgo * 60_000).toISOString()
    const payload = {
      author_name: post.author_name,
      author_color: post.author_color,
      category: post.category,
      caption: post.caption,
      location: post.location,
      image_url: publicUrl,
      upvotes: post.upvotes,
      created_at: createdAt,
    }
    const existing = existingRows.find((row) => row.author_name === post.author_name && row.caption === post.caption)
    if (existing) {
      const update = await client.from('purity_acts').update(payload).eq('id', existing.id).select('id').single()
      if (update.error) throw new Error(`Could not refresh the ${post.author_name} act: ${update.error.message}`)
      desiredIds.push(update.data.id)
    } else {
      const insert = await client.from('purity_acts').insert(payload).select('id').single()
      if (insert.error) throw new Error(`Could not add the ${post.author_name} act: ${insert.error.message}`)
      desiredIds.push(insert.data.id)
    }
    console.log(`Ready: ${post.source} (${Math.round(compressed.bytes.length / 1024)} KB, HTTP ${response.status}).`)
  }

  const staleIds = existingRows.filter((row) => !desiredIds.includes(row.id)).map((row) => row.id)
  if (staleIds.length) {
    const removal = await client.from('purity_acts').delete().in('id', staleIds)
    if (removal.error) throw new Error(`Could not remove older feed acts: ${removal.error.message}`)
  }
  console.log(`Manta feed refreshed with ${desiredIds.length} real community photos.`)
} finally {
  await rm(workDirectory, { recursive: true, force: true })
}
