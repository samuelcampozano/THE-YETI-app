import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const languages = ['es', 'en', 'fr', 'pt']

function parseEnv(source) {
  return Object.fromEntries(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    return [[match[1], match[2].replace(/^(['"])(.*)\1$/, '$2')]]
  }))
}

const env = parseEnv(await readFile('.env.local', 'utf8'))
if (!env.VITE_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Live Supabase server credentials are missing from .env.local.')
}

const supabase = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const knownTranslations = new Map([
  ['Riego temprano para que este arbolito aguante el sol manabita.', {
    es: 'Riego temprano para que este arbolito aguante el sol manabita.',
    en: 'An early watering so this little tree can stand up to the Manabí sun.',
    fr: 'Un arrosage matinal pour aider ce petit arbre à tenir sous le soleil du Manabí.',
    pt: 'Uma rega cedo para esta mudinha aguentar o sol de Manabí.',
  }],
  ['Compra del mercado con bolsa de malla. Cero fundas, fruta para todos.', {
    es: 'Compra del mercado con bolsa de malla. Cero fundas, fruta para todos.',
    en: 'Market haul in a mesh bag. No plastic bags, fruit for everyone.',
    fr: 'Les courses du marché dans un sac en filet. Pas de sac plastique, des fruits pour tout le monde.',
    pt: 'Compras na feira com sacola de tela. Sem sacolas plásticas, fruta para todo mundo.',
  }],
  ['Botella rellenable y vaso propio para recorrer el malecón.', {
    es: 'Botella rellenable y vaso propio para recorrer el malecón.',
    en: 'A refillable bottle and my own cup for a stroll along the waterfront.',
    fr: 'Une gourde à remplir et mon propre gobelet pour longer le front de mer.',
    pt: 'Garrafa reutilizável e meu próprio copo para passear pelo calçadão.',
  }],
  ['El Murciélago amaneció con plástico en la orilla. Nos llevamos una bolsa llena.', {
    es: 'El Murciélago amaneció con plástico en la orilla. Nos llevamos una bolsa llena.',
    en: 'Playa El Murciélago was littered with plastic this morning. We filled a whole bag.',
    fr: 'Au petit matin, du plastique jonchait la plage El Murciélago. Nous en avons rempli un sac.',
    pt: 'A Playa El Murciélago amanheceu com plástico na areia. Enchemos uma sacola inteira.',
  }],
  ['Manejar', {
    es: 'Manejar', en: 'To handle', fr: 'Gérer', pt: 'Lidar',
  }],
  ['Me apunto para la próxima jornada 🙌', {
    es: 'Me apunto para la próxima jornada 🙌', en: 'Count me in for the next cleanup 🙌',
    fr: 'Je viens au prochain nettoyage 🙌', pt: 'Tô dentro da próxima ação 🙌',
  }],
  ['Qué lindo detalle para el barrio.', {
    es: 'Qué lindo detalle para el barrio.', en: 'Such a lovely thing to do for the neighborhood.',
    fr: 'Une si belle attention pour le quartier.', pt: 'Que gesto bonito pelo bairro.',
  }],
  ['Una botella a la vez, así se hace.', {
    es: 'Una botella a la vez, así se hace.', en: 'One bottle at a time. That’s the way.',
    fr: 'Une bouteille à la fois, c’est comme ça qu’on avance.', pt: 'Uma garrafa de cada vez, é assim mesmo.',
  }],
  ['Por aquí pasamos el sábado. Gracias por cuidar nuestra orilla.', {
    es: 'Por aquí pasamos el sábado. Gracias por cuidar nuestra orilla.',
    en: 'We came by here on Saturday. Thanks for looking after our shore.',
    fr: 'Nous sommes passés samedi. Merci de prendre soin de notre rivage.',
    pt: 'Passamos por aqui no sábado. Obrigado por cuidar da nossa praia.',
  }],
  ['El parque se disfruta más cuando lo cuidamos juntos.', {
    es: 'El parque se disfruta más cuando lo cuidamos juntos.',
    en: 'The park is even better when we look after it together.',
    fr: 'Le parc est encore plus agréable quand on en prend soin ensemble.',
    pt: 'O parque fica ainda melhor quando cuidamos dele juntos.',
  }],
  ['Llevo mi canasta la próxima semana 🧺', {
    es: 'Llevo mi canasta la próxima semana 🧺', en: 'I’ll bring my basket next week 🧺',
    fr: 'J’apporte mon panier la semaine prochaine 🧺', pt: 'Vou levar minha cesta na semana que vem 🧺',
  }],
  ['¡Qué lindo ver esa playa más limpia! La brisa ya se siente distinta ❄️', {
    es: '¡Qué lindo ver esa playa más limpia! La brisa ya se siente distinta ❄️',
    en: 'So good to see that beach cleaner! You can already feel the difference in the breeze ❄️',
    fr: 'Quel plaisir de voir cette plage plus propre ! La brise semble déjà différente ❄️',
    pt: 'Que bom ver essa praia mais limpa! Até a brisa parece diferente ❄️',
  }],
  ['Tarqui tiene mercado bonito y cada vez menos fundas. ¡Vamos!', {
    es: 'Tarqui tiene mercado bonito y cada vez menos fundas. ¡Vamos!',
    en: 'Tarqui’s market is lovely, and there are fewer plastic bags every time. Let’s go!',
    fr: 'Le marché de Tarqui est superbe, et il y a de moins en moins de sacs plastique. On continue !',
    pt: 'O mercado de Tarqui é lindo, e cada vez tem menos sacolas plásticas. Vamos nessa!',
  }],
  ['Justo pasé por el Malecón hoy. Grande ese hábito 💧', {
    es: 'Justo pasé por el Malecón hoy. Grande ese hábito 💧',
    en: 'I just passed the Malecón today. Love that habit 💧',
    fr: 'Je viens de passer par le Malecón. J’adore cette habitude 💧',
    pt: 'Passei pelo Malecón hoje. Adorei esse hábito 💧',
  }],
  ['Ese arbolito nos dará sombra a todos. Buen gesto 🌱', {
    es: 'Ese arbolito nos dará sombra a todos. Buen gesto 🌱',
    en: 'That little tree will give us all some shade. Lovely gesture 🌱',
    fr: 'Ce petit arbre nous fera de l’ombre à tous. Beau geste 🌱',
    pt: 'Essa arvorezinha vai dar sombra pra todo mundo. Belo gesto 🌱',
  }],
  ['Zz', { es: 'Zz', en: 'Zzz', fr: 'Zzz', pt: 'Zzz' }],
])

const knownLocations = new Map([
  ['Parque de la Madre, Manta', { es: 'Parque de la Madre, Manta', en: 'Parque de la Madre, Manta', fr: 'Parque de la Madre, Manta', pt: 'Parque de la Madre, Manta' }],
  ['Mercado de Tarqui, Manta', { es: 'Mercado de Tarqui, Manta', en: 'Mercado de Tarqui, Manta', fr: 'Mercado de Tarqui, Manta', pt: 'Mercado de Tarqui, Manta' }],
  ['Malecón Escénico, Manta', { es: 'Malecón Escénico, Manta', en: 'Malecón Escénico, Manta', fr: 'Malecón Escénico, Manta', pt: 'Malecón Escénico, Manta' }],
  ['Playa El Murciélago, Manta', { es: 'Playa El Murciélago, Manta', en: 'Playa El Murciélago, Manta', fr: 'Playa El Murciélago, Manta', pt: 'Playa El Murciélago, Manta' }],
])

function cleanTranslation(value) {
  return value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim()
}

async function translateText(text, sourceLang, targetLang) {
  if (sourceLang === targetLang || !text) return text
  const endpoint = new URL('https://api.mymemory.translated.net/get')
  endpoint.searchParams.set('q', text)
  endpoint.searchParams.set('langpair', `${sourceLang}|${targetLang}`)
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(3500) })
  if (!response.ok) throw new Error(`Translation request returned HTTP ${response.status}.`)
  const result = await response.json()
  const translated = result.responseData?.translatedText
  if (result.responseStatus !== 200 || typeof translated !== 'string' || !translated.trim()) {
    throw new Error('Translation provider returned no text.')
  }
  return cleanTranslation(translated)
}

async function readAll(table) {
  const rows = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.from(table).select('*').order('id').range(offset, offset + 999)
    if (error) throw error
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < 1000) return rows
  }
}

async function getContentTranslations(text, sourceLang, existing = {}) {
  const manual = sourceLang === 'es' ? knownTranslations.get(text) : null
  const translations = { ...existing }
  for (const language of languages) {
    const current = typeof translations[language] === 'string' ? translations[language].trim() : ''
    if (current) continue
    if (manual?.[language]) {
      translations[language] = manual[language]
    } else {
      translations[language] = await translateText(text, sourceLang, language)
    }
  }
  return Object.fromEntries(languages.map((language) => [language, translations[language]]))
}

async function updateRows(table, rows, textColumn) {
  let updated = 0
  for (const row of rows) {
    const sourceLang = languages.includes(row.source_lang) ? row.source_lang : 'es'
    const translations = await getContentTranslations(row[textColumn], sourceLang, row.translations)
    if (table === 'purity_acts') {
      const locations = row.location
        ? knownLocations.get(row.location) ?? Object.fromEntries(languages.map((language) => [language, row.location]))
        : {}
      translations.locations = locations
    }
    const { error } = await supabase.from(table).update({ source_lang: sourceLang, translations }).eq('id', row.id)
    if (error) throw error
    updated += 1
  }
  return updated
}

const [acts, comments] = await Promise.all([
  readAll('purity_acts'),
  readAll('purity_comments'),
])
const updatedActs = await updateRows('purity_acts', acts, 'caption')
const updatedComments = await updateRows('purity_comments', comments, 'body')

console.log(`Backfilled translations for ${updatedActs} acts and ${updatedComments} comments.`)
