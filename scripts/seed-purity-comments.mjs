import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

function parseEnv(source) {
  return Object.fromEntries(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    const value = match[2].replace(/^(['"])(.*)\1$/, '$2')
    return [[match[1], value]]
  }))
}

const env = parseEnv(await readFile('.env.local', 'utf8'))
if (!env.VITE_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Live Supabase server credentials are missing from .env.local.')
}

const supabase = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const conversations = [
  [
    { author_name: 'NubeAzul#26', author_color: '#A5F3FC', body: '¡Qué lindo ver esa playa más limpia! La brisa ya se siente distinta ❄️' },
    { author_name: 'MateoDelMar#41', author_color: '#86EFAC', body: 'Por aquí pasamos el sábado. Gracias por cuidar nuestra orilla.' },
    { author_name: 'SolYeti#63', author_color: '#FDE68A', body: 'Me apunto para la próxima jornada 🙌' },
  ],
  [
    { author_name: 'LunaPolar#18', author_color: '#C4B5FD', body: 'Justo pasé por el Malecón hoy. Grande ese hábito 💧' },
    { author_name: 'OlaClara#32', author_color: '#67E8F9', body: 'Una botella a la vez, así se hace.' },
  ],
  [
    { author_name: 'MareaMansa#55', author_color: '#93C5FD', body: 'Santa Marianita nos espera el finde. ¿Quién se suma?' },
    { author_name: 'BrisaManabita#20', author_color: '#F9A8D4', body: 'Qué buena energía. La costa es de todos 🌊' },
    { author_name: 'NieveVerde#71', author_color: '#86EFAC', body: 'Gracias por dejar este rincón mejor.' },
  ],
  [
    { author_name: 'PachaYeti#13', author_color: '#FDE68A', body: 'Tarqui tiene mercado bonito y cada vez menos fundas. ¡Vamos!' },
    { author_name: 'CopoCostero#84', author_color: '#A5F3FC', body: 'Llevo mi canasta la próxima semana 🧺' },
  ],
  [
    { author_name: 'RioClaro#37', author_color: '#86EFAC', body: 'Ese arbolito nos dará sombra a todos. Buen gesto 🌱' },
    { author_name: 'ValentinaYeti#29', author_color: '#C4B5FD', body: 'El parque se disfruta más cuando lo cuidamos juntos.' },
    { author_name: 'PicoDeHielo#62', author_color: '#93C5FD', body: 'Qué lindo detalle para el barrio.' },
  ],
  [
    { author_name: 'TortugaManta#08', author_color: '#6EE7B7', body: 'San Mateo merece una costa tranquila para las tortugas.' },
    { author_name: 'NieveMarina#46', author_color: '#BAE6FD', body: 'Gracias por sacar ese nylon del agua 🐢' },
  ],
]

const { data: acts, error: actsError } = await supabase
  .from('purity_acts')
  .select('id, caption, location, created_at')
  .order('created_at', { ascending: false })
  .limit(6)

if (actsError) throw actsError
if (!acts?.length) throw new Error('No community acts are available for comment seeding.')

function conversationIndex(act, fallbackIndex) {
  const value = `${act.location ?? ''} ${act.caption}`.toLowerCase()
  if (value.includes('murci')) return 0
  if (value.includes('malec')) return 1
  if (value.includes('santa marianita')) return 2
  if (value.includes('tarqui')) return 3
  if (value.includes('madre') || value.includes('parque')) return 4
  if (value.includes('san mateo')) return 5
  return fallbackIndex % conversations.length
}

const { data: existing, error: existingError } = await supabase
  .from('purity_comments')
  .select('act_id, author_name, body')
  .in('act_id', acts.map((act) => act.id))

if (existingError) throw existingError
const known = new Set((existing ?? []).map((comment) => `${comment.act_id}:${comment.author_name}:${comment.body}`))
const pending = []

for (const [actIndex, act] of acts.entries()) {
  const rows = conversations[conversationIndex(act, actIndex)]
  for (const [commentIndex, comment] of rows.entries()) {
    const key = `${act.id}:${comment.author_name}:${comment.body}`
    if (known.has(key)) continue
    const desiredTime = Date.now() - (commentIndex + 1) * 60_000
    const afterAct = new Date(act.created_at).getTime() + (commentIndex + 1) * 30_000
    const createdAt = Math.min(Date.now(), Math.max(desiredTime, afterAct))
    pending.push({ ...comment, act_id: act.id, created_at: new Date(createdAt).toISOString() })
  }
}

if (pending.length) {
  const { error } = await supabase.from('purity_comments').insert(pending)
  if (error) throw error
}

console.log(`Added ${pending.length} community replies across ${acts.length} Manta acts.`)
