import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { createClient } from '@supabase/supabase-js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function parseEnv(source) {
  return Object.fromEntries(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    let value = match[2]
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    return [[match[1], value]]
  }))
}

const env = parseEnv(await readFile(resolve(root, '.env.local'), 'utf8'))
const url = env.VITE_SUPABASE_URL
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_ANON_KEY
if (!url || !key) throw new Error('Supabase URL or publishable key is missing from .env.local.')
const client = createClient(url, key, { auth: { persistSession: false } })

const posts = [
  { slug: 'manta-water-refill', caption: 'A little refill goes a long way.', location: 'Manta, EC', category: 'clean_water', author_name: 'BrisaYeti#24', author_color: '#60A5FA', upvotes: 12, image: 'photo-1500530855697-b586d89ba3ee' },
  { slug: 'playa-murcielago-morning', caption: 'Morning walk, lighter shoreline.', location: 'Playa Murciélago, Manta', category: 'beach_street', author_name: 'LunaGlacier#08', author_color: '#A78BFA', upvotes: 9, image: 'photo-1518837695005-2083093ee35b' },
  { slug: 'second-life-jar', caption: 'This jar gets another round.', location: 'Manta, EC', category: 'zero_waste', author_name: 'NieveFria#19', author_color: '#38BDF8', upvotes: 7, image: 'photo-1542601906990-b4d3fb778b09' },
  { slug: 'san-mateo-street', caption: 'A clean corner for the walk home.', location: 'San Mateo, EC', category: 'beach_street', author_name: 'SolYeti#42', author_color: '#34D399', upvotes: 14, image: 'photo-1472214103451-9374bd1c798e' },
  { slug: 'creek-after-rain', caption: 'Cleared a path for the next rain.', location: 'Portoviejo, EC', category: 'clean_water', author_name: 'MareaAzul#31', author_color: '#818CF8', upvotes: 6, image: 'photo-1469474968028-56623f02e42e' },
  { slug: 'shared-shade', caption: 'Planted a little shade for later.', location: 'Montecristi, EC', category: 'good_deed', author_name: 'NubePura#56', author_color: '#F472B6', upvotes: 10, image: 'photo-1507525428034-b723cf961d3e' },
]

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}
function pngChunk(type, data) {
  const name = Buffer.from(type)
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length)
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([name, data])))
  return Buffer.concat([length, name, data, checksum])
}
function makeFallback(index) {
  const width = 600, height = 375
  const topColors = [[150, 218, 246], [113, 198, 229], [172, 225, 242], [124, 205, 226], [145, 215, 233], [107, 195, 222]]
  const bottomColors = [[39, 133, 159], [29, 105, 141], [51, 143, 130], [29, 122, 139], [49, 139, 147], [25, 116, 153]]
  const top = topColors[index], bottom = bottomColors[index]
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    const offset = y * (width * 4 + 1); raw[offset] = 0
    const amount = y / (height - 1)
    for (let x = 0; x < width; x++) {
      const wave = Math.sin((x + index * 71) / 43) * 13 + Math.sin((x - y) / 77) * 8
      const boundary = 245 + wave
      const color = y > boundary ? bottom : top
      const at = offset + 1 + x * 4
      raw[at] = Math.round(color[0] * (1 - amount) + 255 * amount * 0.05)
      raw[at + 1] = Math.round(color[1] * (1 - amount) + 255 * amount * 0.05)
      raw[at + 2] = Math.round(color[2] * (1 - amount) + 255 * amount * 0.05)
      raw[at + 3] = 255
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4)
  header[8] = 8; header[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

async function fetchPhoto(photoId, index) {
  try {
    const response = await fetch(`https://images.unsplash.com/${photoId}?auto=format&fit=crop&w=1200&q=82&fm=jpg`, { signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error(`image request returned ${response.status}`)
    return { bytes: Buffer.from(await response.arrayBuffer()), contentType: 'image/jpeg', extension: 'jpg' }
  } catch {
    return { bytes: makeFallback(index), contentType: 'image/png', extension: 'png' }
  }
}

const { data: existing, error: readError } = await client.from('purity_acts').select('caption')
if (readError) throw readError
const knownCaptions = new Set((existing ?? []).map((row) => row.caption))
let inserted = 0

for (const [index, post] of posts.entries()) {
  if (knownCaptions.has(post.caption)) continue
  const photo = await fetchPhoto(post.image, index)
  const path = `community/${post.slug}.${photo.extension}`
  const { error: uploadError } = await client.storage.from('purity-photos').upload(path, new Blob([photo.bytes], { type: photo.contentType }), {
    contentType: photo.contentType,
    cacheControl: '31536000',
    upsert: true,
  })
  if (uploadError) throw uploadError
  const { data: publicUrl } = client.storage.from('purity-photos').getPublicUrl(path)
  const { error: insertError } = await client.from('purity_acts').insert({
    author_name: post.author_name,
    author_color: post.author_color,
    category: post.category,
    caption: post.caption,
    location: post.location,
    image_url: publicUrl.publicUrl,
    upvotes: post.upvotes,
  })
  if (insertError) throw insertError
  knownCaptions.add(post.caption)
  inserted++
}

console.log(inserted ? `Added ${inserted} community moments to the live feed.` : 'The community moments are already in the feed.')
