import { randomUUID } from 'node:crypto'
import { open, readFile, rename, rm, stat } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const execFileAsync = promisify(execFile)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sourceDirectory = resolve(root, '..', 'YETI IMAGES SOCIAL MEDIA')
const whitelistPath = '/tmp/yetipure-moderator/whitelist.json'
const bucket = 'purity-photos'
const maxPhotoBytes = 280 * 1024
const locales = ['es', 'en', 'fr', 'pt']

function parseEnv(source) {
  return Object.fromEntries(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    const value = match[2].replace(/^(['"])(.*)\1$/, '$2')
    return [[match[1], value]]
  }))
}

const localEnv = parseEnv(await readFile(resolve(root, '.env.local'), 'utf8'))
const privateEnv = parseEnv(await readFile(resolve(root, '.env'), 'utf8'))
const supabaseUrl = localEnv.VITE_SUPABASE_URL
const serviceRoleKey = localEnv.SUPABASE_SERVICE_ROLE_KEY
const managementToken = privateEnv.SUPABASE_ACCESS_TOKEN
if (!managementToken || !supabaseUrl || !serviceRoleKey) {
  throw new Error('Live Supabase configuration is missing from the local environment files.')
}

const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const translate = (es, en, fr, pt) => ({ es, en, fr, pt })
const comment = (author_name, author_color, body, translations, minutesAfter) => ({
  author_name,
  author_color,
  body,
  source_lang: 'es',
  translations,
  minutesAfter,
})

const posts = [
  {
    file: '1 BrisaMurcielago#14 .jpeg',
    author_name: 'BrisaMurcielago#14',
    author_color: '#38BDF8',
    category: 'beach_street',
    caption: 'El Murciélago amaneció con plástico en la orilla. Nos llevamos una bolsa llena.',
    translations: translate(
      'El Murciélago amaneció con plástico en la orilla. Nos llevamos una bolsa llena.',
      'Playa El Murciélago was littered with plastic this morning. We filled a whole bag.',
      'Au petit matin, du plastique jonchait la plage El Murciélago. Nous en avons rempli un sac.',
      'A Playa El Murciélago amanheceu com plástico na areia. Enchemos uma sacola inteira.',
    ),
    location: 'Playa El Murciélago, Manta',
    locationTranslations: translate('Playa El Murciélago, Manta', 'Playa El Murciélago, Manta', 'Playa El Murciélago, Manta', 'Playa El Murciélago, Manta'),
    upvotes: 31,
    minutesAgo: 8,
    comments: [
      comment('NubeAzul#26', '#A5F3FC', '¡Qué lindo ver esa playa más limpia! La brisa ya se siente distinta ❄️', translate('¡Qué lindo ver esa playa más limpia! La brisa ya se siente distinta ❄️', 'So lovely to see that beach cleaner! You can already feel the breeze shift ❄️', 'Quel plaisir de voir cette plage plus propre ! On sent déjà la différence dans la brise ❄️', 'Que bom ver essa praia mais limpa! A brisa já parece outra ❄️'), 4),
      comment('MateoDelMar#41', '#86EFAC', 'Por aquí pasamos el sábado. Gracias por cuidar nuestra orilla.', translate('Por aquí pasamos el sábado. Gracias por cuidar nuestra orilla.', 'We came by here on Saturday. Thanks for looking after our shore.', 'Nous sommes passés samedi. Merci de prendre soin de notre rivage.', 'Passamos por aqui no sábado. Obrigado por cuidar da nossa praia.'), 8),
    ],
  },
  {
    file: 'YetiCostero#88.jpeg',
    author_name: 'YetiCostero#88',
    author_color: '#34D399',
    category: 'zero_waste',
    caption: 'Botella rellenable y vaso propio para recorrer el malecón.',
    translations: translate(
      'Botella rellenable y vaso propio para recorrer el malecón.',
      'A refillable bottle and my own cup for a stroll along the waterfront.',
      'Une gourde à remplir et mon propre gobelet pour longer le front de mer.',
      'Garrafa reutilizável e meu próprio copo para passear pelo calçadão.',
    ),
    location: 'Malecón Escénico, Manta',
    locationTranslations: translate('Malecón Escénico, Manta', 'Malecón Escénico, Manta', 'Malecón Escénico, Manta', 'Malecón Escénico, Manta'),
    upvotes: 22,
    minutesAgo: 36,
    comments: [
      comment('LunaPolar#18', '#C4B5FD', 'Justo pasé por el Malecón hoy. Grande ese hábito 💧', translate('Justo pasé por el Malecón hoy. Grande ese hábito 💧', 'I passed by the Malecón today. Love that habit 💧', 'Je suis passée au Malecón aujourd’hui. J’adore cette habitude 💧', 'Passei pelo Malecón hoje. Adorei esse hábito 💧'), 4),
      comment('OlaClara#32', '#67E8F9', 'Una botella a la vez, así se hace.', translate('Una botella a la vez, así se hace.', 'One bottle at a time. That’s the way.', 'Une bouteille à la fois, c’est comme ça qu’on avance.', 'Uma garrafa de cada vez, é assim mesmo.'), 8),
    ],
  },
  {
    file: 'ManabiPuro#51.jpeg',
    author_name: 'ManabiPuro#51',
    author_color: '#818CF8',
    category: 'zero_waste',
    caption: 'Compra del mercado con bolsa de malla. Cero fundas, fruta para todos.',
    translations: translate(
      'Compra del mercado con bolsa de malla. Cero fundas, fruta para todos.',
      'Market haul in a mesh bag. No plastic bags, fruit for everyone.',
      'Les courses du marché dans un sac en filet. Pas de sac plastique, des fruits pour tout le monde.',
      'Compras na feira com sacola de tela. Sem sacolas plásticas, fruta para todo mundo.',
    ),
    location: 'Mercado de Tarqui, Manta',
    locationTranslations: translate('Mercado de Tarqui, Manta', 'Mercado de Tarqui, Manta', 'Mercado de Tarqui, Manta', 'Mercado de Tarqui, Manta'),
    upvotes: 18,
    minutesAgo: 92,
    comments: [
      comment('PachaYeti#13', '#FDE68A', 'Tarqui tiene mercado bonito y cada vez menos fundas. ¡Vamos!', translate('Tarqui tiene mercado bonito y cada vez menos fundas. ¡Vamos!', 'Tarqui has such a lovely market, and fewer plastic bags every week. Let’s go!', 'Le marché de Tarqui est si beau, et il y a de moins en moins de sacs plastiques. On continue !', 'Tarqui tem uma feira linda e cada vez menos sacolas plásticas. Vamos nessa!'), 4),
      comment('CopoCostero#84', '#A5F3FC', 'Llevo mi canasta la próxima semana 🧺', translate('Llevo mi canasta la próxima semana 🧺', 'I’m bringing my basket next week 🧺', 'J’apporte mon panier la semaine prochaine 🧺', 'Vou levar minha cesta na próxima semana 🧺'), 8),
    ],
  },
  {
    file: 'GlaciarVerde#09.jpeg',
    author_name: 'GlaciarVerde#09',
    author_color: '#A78BFA',
    category: 'good_deed',
    caption: 'Riego temprano para que este arbolito aguante el sol manabita.',
    translations: translate(
      'Riego temprano para que este arbolito aguante el sol manabita.',
      'An early watering so this little tree can stand up to the Manabí sun.',
      'Un arrosage matinal pour aider ce petit arbre à tenir sous le soleil du Manabí.',
      'Uma rega cedo para esta mudinha aguentar o sol de Manabí.',
    ),
    location: 'Parque de la Madre, Manta',
    locationTranslations: translate('Parque de la Madre, Manta', 'Parque de la Madre, Manta', 'Parque de la Madre, Manta', 'Parque de la Madre, Manta'),
    upvotes: 12,
    minutesAgo: 176,
    comments: [
      comment('RioClaro#37', '#86EFAC', 'Ese arbolito nos dará sombra a todos. Buen gesto 🌱', translate('Ese arbolito nos dará sombra a todos. Buen gesto 🌱', 'That little tree will give us all some shade. Lovely gesture 🌱', 'Ce petit arbre nous fera de l’ombre à tous. Beau geste 🌱', 'Essa arvorezinha vai dar sombra pra todo mundo. Belo gesto 🌱'), 4),
      comment('ValentinaYeti#29', '#C4B5FD', 'El parque se disfruta más cuando lo cuidamos juntos.', translate('El parque se disfruta más cuando lo cuidamos juntos.', 'The park is even better when we look after it together.', 'Le parc est encore plus agréable quand on en prend soin ensemble.', 'O parque fica ainda melhor quando cuidamos dele juntos.'), 8),
    ],
  },
  {
    file: 'SolCostero#21.jpeg',
    author_name: 'SolCostero#21',
    author_color: '#F59E0B',
    category: 'good_deed',
    caption: 'Con este sol de mediodía en Manta dejamos agüita fresca y limpia en la sombra para los peluditos del barrio. ¡Llegó en segundos!',
    translations: translate(
      'Con este sol de mediodía en Manta dejamos agüita fresca y limpia en la sombra para los peluditos del barrio. ¡Llegó en segundos!',
      'Under this midday Manta sun, we left fresh clean water in the shade for the neighborhood strays. He showed up in seconds!',
      "Sous ce soleil de midi à Manta, nous avons laissé de l'eau fraîche à l'ombre pour les chiens du quartier. Il est arrivé en quelques secondes !",
      'Com este sol de meio-dia em Manta, deixamos água fresca e limpa na sombra para os cães do bairro. Ele chegou em segundos!',
    ),
    location: 'Ciudadela Universitaria, Manta',
    locationTranslations: translate('Ciudadela Universitaria, Manta', 'Ciudadela Universitaria, Manta', 'Ciudadela Universitaria, Manta', 'Ciudadela Universitaria, Manta'),
    upvotes: 34,
    minutesAgo: 18,
    comments: [
      comment('BrisaMurcielago#14', '#38BDF8', '¡Ese gesto vale oro! En mi cuadra también pusimos uno afuera.', translate('¡Ese gesto vale oro! En mi cuadra también pusimos uno afuera.', 'That gesture is pure gold! We put a bowl outside on my block too.', "Ce geste vaut de l'or ! On en a mis un dehors dans ma rue aussi.", 'Esse gesto vale ouro! Na minha rua também colocamos um lá fora.'), 4),
      comment('NieveSanMateo#77', '#BAE6FD', 'Qué carita tan feliz tomando agua fresca ❄️', translate('Qué carita tan feliz tomando agua fresca ❄️', 'Look how happy he is drinking fresh water ❄️', "Quelle bouille heureuse en buvant de l'eau fraîche ❄️", 'Que carinha feliz bebendo água fresca ❄️'), 8),
      comment('YetiCostero#88', '#34D399', 'Pequeños detalles que cambian el día entero.', translate('Pequeños detalles que cambian el día entero.', 'Small gestures that make the whole day better.', 'De petits gestes qui changent toute la journée.', 'Pequenos gestos que transformam o dia inteiro.'), 11),
    ],
  },
  {
    file: 'MareaClara#64.jpeg',
    author_name: 'MareaClara#64',
    author_color: '#0EA5E9',
    category: 'beach_street',
    caption: 'Caminata rápida por Barbasquillo y llenamos un frasco solo con microplásticos y tapitas escondidas en la arena.',
    translations: translate(
      'Caminata rápida por Barbasquillo y llenamos un frasco solo con microplásticos y tapitas escondidas en la arena.',
      'Quick walk along Barbasquillo and we filled a whole jar with microplastics and bottle caps hidden in the sand.',
      'Petite marche à Barbasquillo et nous avons rempli un bocal entier de microplastiques et de bouchons cachés dans le sable.',
      'Caminhada rápida por Barbasquillo e enchemos um pote inteiro só com microplásticos e tampinhas escondidas na areia.',
    ),
    location: 'Playa Barbasquillo, Manta',
    locationTranslations: translate('Playa Barbasquillo, Manta', 'Playa Barbasquillo, Manta', 'Playa Barbasquillo, Manta', 'Playa Barbasquillo, Manta'),
    upvotes: 29,
    minutesAgo: 32,
    comments: [
      comment('OlaFria#302', '#67E8F9', 'Las tapitas son lo que más aparece cerca de las rocas, tremendo trabajo ❄️', translate('Las tapitas son lo que más aparece cerca de las rocas, tremendo trabajo ❄️', 'Bottle caps always pile up near the rocks—awesome work ❄️', 'Les bouchons s’accumulent toujours près des rochers, super travail ❄️', 'As tampinhas sempre acumulam perto das pedras, ótimo trabalho ❄️'), 4),
      comment('ManabiPuro#51', '#818CF8', '¡Qué buena idea llevar frasco reutilizado para lo más pequeño!', translate('¡Qué buena idea llevar frasco reutilizado para lo más pequeño!', 'Such a smart idea bringing a reused jar for the tiny pieces!', 'Super idée d’apporter un bocal réutilisé pour les petits débris !', 'Que ótima ideia levar um pote reutilizado para os pedaços pequenos!'), 8),
    ],
  },
  {
    file: 'BrisaAzul#108.jpeg',
    author_name: 'BrisaAzul#108',
    author_color: '#0284C7',
    category: 'clean_water',
    caption: 'Recargando termo en la cafetería en vez de comprar botella plástica. Cada recarga cuenta.',
    translations: translate(
      'Recargando termo en la cafetería en vez de comprar botella plástica. Cada recarga cuenta.',
      'Refilling my bottle at the café instead of buying single-use plastic. Every refill counts.',
      "Remplissage de ma gourde au café au lieu d'acheter une bouteille en plastique. Chaque recharge compte.",
      'Recarregando minha garrafa na cafeteria em vez de comprar plástico descartável. Cada recarga conta.',
    ),
    location: 'Avenida Flavio Reyes, Manta',
    locationTranslations: translate('Avenida Flavio Reyes, Manta', 'Avenida Flavio Reyes, Manta', 'Avenida Flavio Reyes, Manta', 'Avenida Flavio Reyes, Manta'),
    upvotes: 24,
    minutesAgo: 55,
    comments: [
      comment('YetiCostero#88', '#34D399', 'Qué buen dato que recarguen sin problema por la Flavio Reyes.', translate('Qué buen dato que recarguen sin problema por la Flavio Reyes.', 'Great to know they refill happily along Flavio Reyes.', 'Bon à savoir qu’ils remplissent sans problème sur Flavio Reyes.', 'Ótimo saber que recarregam numa boa pela Flavio Reyes.'), 4),
      comment('GlaciarVerde#09', '#A78BFA', 'Yo ya no salgo de casa sin mi termo frío.', translate('Yo ya no salgo de casa sin mi termo frío.', 'I never leave home without my insulated bottle anymore.', 'Je ne sors plus jamais sans ma gourde isotherme.', 'Eu já não saio de casa sem minha garrafa térmica.'), 8),
    ],
  },
  {
    file: 'YetiPacifico#93.jpeg',
    author_name: 'YetiPacifico#93',
    author_color: '#06B6D4',
    category: 'beach_street',
    caption: 'Sacamos un tremendo enredo de cabos plásticos que trajo la marea en Piedra Larga antes de que vuelva al mar.',
    translations: translate(
      'Sacamos un tremendo enredo de cabos plásticos que trajo la marea en Piedra Larga antes de que vuelva al mar.',
      'Pulled a massive tangle of plastic maritime rope washed up at Piedra Larga before the tide took it back out.',
      'Nous avons retiré un énorme amas de cordages en plastique échoués à Piedra Larga avant que la marée ne les reprenne.',
      'Retiramos um enorme emaranhado de cordas plásticas que a maré trouxe em Piedra Larga antes que voltasse ao mar.',
    ),
    location: 'Playa Piedra Larga, Manta',
    locationTranslations: translate('Playa Piedra Larga, Manta', 'Playa Piedra Larga, Manta', 'Playa Piedra Larga, Manta', 'Playa Piedra Larga, Manta'),
    upvotes: 31,
    minutesAgo: 85,
    comments: [
      comment('BrisaMurcielago#14', '#38BDF8', 'Eso suele atrapar tortugas marinas, gracias por sacarlo a tiempo 🙌', translate('Eso suele atrapar tortugas marinas, gracias por sacarlo a tiempo 🙌', 'Sea turtles get tangled in those all the time—thank you for pulling it out 🙌', 'Les tortues marines s’y emmêlent souvent, merci de l’avoir retiré à temps 🙌', 'Tartarugas marinhas costumam ficar presas nisso, obrigado por tirar a tempo 🙌'), 5),
      comment('MareaClara#64', '#0EA5E9', '¡Tremendo rescate costero! Piedra Larga se lo merece.', translate('¡Tremendo rescate costero! Piedra Larga se lo merece.', 'Huge coastal rescue! Piedra Larga deserves that.', 'Super sauvetage côtier ! Piedra Larga le mérite bien.', 'Grande resgate costeiro! Piedra Larga merece.'), 9),
    ],
  },
  {
    file: 'EcoEsteros#45.jpeg',
    author_name: 'EcoEsteros#45',
    author_color: '#10B981',
    category: 'zero_waste',
    caption: 'Todo lavado, aplastado y separado listo para entregarle al reciclador del sector esta tarde. Cero mezcla con basura común.',
    translations: translate(
      'Todo lavado, aplastado y separado listo para entregarle al reciclador del sector esta tarde. Cero mezcla con basura común.',
      'Everything rinsed, flattened, and sorted ready for our neighborhood recycler this afternoon. Zero mixing with regular trash.',
      'Tout est rincé, aplati et trié pour le recycleur du quartier cet après-midi. Zéro mélange avec les déchets ordinaires.',
      'Tudo lavado, amassado e separado pronto para entregar ao reciclador do bairro hoje à tarde. Zero mistura com lixo comum.',
    ),
    location: 'Parroquia Los Esteros, Manta',
    locationTranslations: translate('Parroquia Los Esteros, Manta', 'Parroquia Los Esteros, Manta', 'Parroquia Los Esteros, Manta', 'Parroquia Los Esteros, Manta'),
    upvotes: 19,
    minutesAgo: 130,
    comments: [
      comment('HieloVerde#17', '#14B8A6', 'Así les ahorramos muchísimo tiempo a los recicladores, excelente hábito.', translate('Así les ahorramos muchísimo tiempo a los recicladores, excelente hábito.', 'That saves recyclers so much time—such a great habit.', 'Cela fait gagner un temps précieux aux recycleurs, excellente habitude.', 'Assim economizamos muito tempo dos recicladores, excelente hábito.'), 4),
      comment('ManabiPuro#51', '#818CF8', 'Súper ordenado ese patio, inspiración total.', translate('Súper ordenado ese patio, inspiración total.', 'Super tidy patio setup, pure inspiration.', 'Terrasse super bien organisée, une vraie inspiration.', 'Quintal super organizado, pura inspiração.'), 8),
    ],
  },
  {
    file: 'HieloVerde#17.jpeg',
    author_name: 'HieloVerde#17',
    author_color: '#14B8A6',
    category: 'zero_waste',
    caption: 'Nuestras cáscaras de cocina de todo el mes ya son abono real para la albahaca y el cilantro del balcón.',
    translations: translate(
      'Nuestras cáscaras de cocina de todo el mes ya son abono real para la albahaca y el cilantro del balcón.',
      'A whole month of kitchen peels turned into rich compost for our balcony basil and cilantro.',
      'Nos épluchures de tout le mois sont devenues un vrai compost pour le basilic et la coriandre du balcon.',
      'Nossas cascas de cozinha do mês inteiro viraram adubo de verdade para o manjericão e o coentro da varanda.',
    ),
    location: 'Barrio Umiña, Manta',
    locationTranslations: translate('Barrio Umiña, Manta', 'Barrio Umiña, Manta', 'Barrio Umiña, Manta', 'Barrio Umiña, Manta'),
    upvotes: 22,
    minutesAgo: 170,
    comments: [
      comment('EcoEsteros#45', '#10B981', '¡Se ven súper verdes esas plantas! Quiero empezar el mío este fin de semana.', translate('¡Se ven súper verdes esas plantas! Quiero empezar el mío este fin de semana.', 'Those herbs look so vibrant! I want to start my own compost bin this weekend.', 'Ces herbes sont magnifiques ! Je veux commencer mon compost ce week-end.', 'Essas ervas estão super verdinhas! Quero começar o meu neste fim de semana.'), 4),
      comment('SolCostero#21', '#F59E0B', 'Albahaca fresca con vista al mar, qué lujo 🌿', translate('Albahaca fresca con vista al mar, qué lujo 🌿', 'Fresh basil with an ocean view—pure luxury 🌿', 'Du basilic frais avec vue sur l’océan, quel luxe 🌿', 'Manjericão fresco com vista para o mar, que luxo 🌿'), 8),
    ],
  },
]

const approvedFiles = new Set(posts.map((post) => post.file))
if (approvedFiles.has('Square Logo.jpeg') || posts.length !== 10) throw new Error('The photo manifest must include exactly ten community photos and no logo.')

function hasCompleteTranslations(value) {
  return value && locales.every((locale) => typeof value[locale] === 'string' && value[locale].trim().length > 0)
}

function preservePlaceName(text) {
  const normalized = text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  return ['manta', 'murcielago', 'malecon escenico', 'santa marianita', 'san mateo', 'tarqui', 'barbasquillo', 'piedra larga', 'los esteros', 'umina', 'flavio reyes', 'ciudadela universitaria', 'parque de la madre'].some((name) => normalized.includes(name))
}

async function translateText(text, sourceLang, targetLang) {
  if (sourceLang === targetLang || !text) return text
  const endpoint = new URL('https://api.mymemory.translated.net/get')
  endpoint.searchParams.set('q', text)
  endpoint.searchParams.set('langpair', `${sourceLang}|${targetLang}`)
  let lastError
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(8000) })
      if (!response.ok) throw new Error(`Translation provider returned HTTP ${response.status}.`)
      const data = await response.json()
      const value = data.responseData?.translatedText
      if (data.responseStatus !== 200 || typeof value !== 'string' || !value.trim()) throw new Error('Translation provider returned no text.')
      return value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim()
    } catch (error) {
      lastError = error
      if (attempt < 2) await new Promise((resolvePromise) => setTimeout(resolvePromise, 350 * (attempt + 1)))
    }
  }
  throw lastError ?? new Error('Translation provider is unavailable.')
}

async function completeMap(sourceText, sourceLang, currentMap, knownMap) {
  const result = { ...(currentMap && typeof currentMap === 'object' ? currentMap : {}), ...(knownMap ?? {}) }
  result[sourceLang] = sourceText
  await Promise.all(locales.filter((locale) => locale !== sourceLang).map(async (locale) => {
    if (typeof result[locale] === 'string' && result[locale].trim()) return
    result[locale] = await translateText(sourceText, sourceLang, locale)
  }))
  return Object.fromEntries(locales.map((locale) => [locale, result[locale]]))
}

async function completeLocationMap(location, currentMap, knownMap) {
  if (!location) return {}
  const result = { ...(currentMap && typeof currentMap === 'object' ? currentMap : {}), ...(knownMap ?? {}) }
  result.es = location
  if (preservePlaceName(location)) {
    for (const locale of locales) result[locale] = location
  } else {
    await Promise.all(locales.filter((locale) => locale !== 'es').map(async (locale) => {
      if (typeof result[locale] === 'string' && result[locale].trim()) return
      result[locale] = await translateText(location, 'es', locale)
    }))
  }
  return Object.fromEntries(locales.map((locale) => [locale, result[locale]]))
}

function validateWhitelist(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Moderator whitelist must be a JSON object.')
  for (const key of ['original_act_ids', 'original_comment_ids', 'original_handles']) {
    if (!Array.isArray(value[key]) || value[key].some((item) => typeof item !== 'string')) {
      throw new Error(`Moderator whitelist has an unexpected ${key} field.`)
    }
  }
  if (typeof value.created_at_utc !== 'string') throw new Error('Moderator whitelist timestamp field is missing.')
  return value
}

async function loadWhitelist() {
  return validateWhitelist(JSON.parse(await readFile(whitelistPath, 'utf8')))
}

async function appendWhitelist({ actIds = [], commentIds = [], handles = [] }) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const before = await readFile(whitelistPath, 'utf8')
    const current = validateWhitelist(JSON.parse(before))
    const merged = {
      ...current,
      original_act_ids: [...new Set([...current.original_act_ids, ...actIds])],
      original_comment_ids: [...new Set([...current.original_comment_ids, ...commentIds])],
      original_handles: [...new Set([...current.original_handles, ...handles])],
    }
    const temporaryPath = `${whitelistPath}.${process.pid}.${randomUUID()}.tmp`
    const file = await open(temporaryPath, 'wx', 0o600)
    try {
      await file.writeFile(`${JSON.stringify(merged, null, 2)}\n`, 'utf8')
      await file.sync()
    } finally {
      await file.close()
    }

    const latest = await readFile(whitelistPath, 'utf8')
    if (latest !== before) {
      await rm(temporaryPath, { force: true })
      continue
    }

    try {
      await rename(temporaryPath, whitelistPath)
      const directory = await open(dirname(whitelistPath), 'r')
      try { await directory.sync() } finally { await directory.close() }
      return
    } catch (error) {
      await rm(temporaryPath, { force: true })
      if (attempt === 3) throw error
    }
  }
  throw new Error('Moderator whitelist changed repeatedly; could not append IDs atomically.')
}

function retryable(error) {
  const status = Number(error?.status ?? error?.statusCode ?? 0)
  return !status || status >= 500 || status === 408 || status === 429
}

async function retry(operation, label, { attempts = 4, delayMs = 400 } = {}) {
  let lastError
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try { return await operation() } catch (error) {
      lastError = error
      if (!retryable(error) || attempt === attempts - 1) break
      await new Promise((resolvePromise) => setTimeout(resolvePromise, delayMs * (2 ** attempt)))
    }
  }
  throw new Error(`${label} failed after retry attempts: ${lastError?.message ?? 'unknown error'}`)
}

function assertNoSlop(text) {
  if (/\b(?:demo|test|sample|mock|supabase|\bai\b)\b/i.test(text)) {
    throw new Error('A post or comment contains blocked copy.')
  }
}

async function compressPhoto(filePath, workDirectory, slug) {
  const source = resolve(sourceDirectory, filePath)
  const outputPath = resolve(workDirectory, `${slug}.webp`)
  const info = await execFileAsync('magick', ['identify', '-format', '%w %h', source])
  const [sourceWidth, sourceHeight] = info.stdout.trim().split(/\s+/).map(Number)
  if (!(sourceWidth > 0 && sourceHeight > 0)) throw new Error(`Could not read image dimensions for ${filePath}.`)

  for (const maxWidth of [1200, 1100, 1000]) {
    for (const quality of [76, 72, 68, 64, 60, 58, 56, 52, 48]) {
      await execFileAsync('magick', [source, '-auto-orient', '-resize', `${maxWidth}x>`, '-strip', '-define', 'webp:method=6', '-quality', String(quality), outputPath])
      const raw = await readFile(outputPath)
      const dimensions = await execFileAsync('magick', ['identify', '-format', '%w %h', outputPath])
      const [width, height] = dimensions.stdout.trim().split(/\s+/).map(Number)
      const bytes = ensureVp8xWebp(raw, width, height)
      if (bytes.length <= maxPhotoBytes) {
        if (width > 1200 || height < 1) throw new Error(`Optimized image ${filePath} has invalid dimensions.`)
        return { bytes, width, height, compressedBytes: bytes.length }
      }
    }
  }
  throw new Error(`Could not compress ${filePath} below ${maxPhotoBytes} bytes.`)
}

function ensureVp8xWebp(input, width, height) {
  const bytes = Buffer.from(input)
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error('Image optimizer did not produce a WebP container.')
  }
  let offset = 12
  const chunks = []
  const types = new Set()
  let existingVp8x = false
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString('ascii', offset, offset + 4)
    const size = bytes.readUInt32LE(offset + 4)
    const end = offset + 8 + size + (size % 2)
    if (end > bytes.length) throw new Error('Image optimizer produced a malformed WebP chunk.')
    types.add(type)
    if (type === 'VP8X') existingVp8x = true
    chunks.push(bytes.subarray(offset, end))
    offset = end
  }
  if (offset !== bytes.length || (!types.has('VP8 ') && !types.has('VP8L'))) {
    throw new Error('Image optimizer produced an unreadable WebP bitstream.')
  }
  if (existingVp8x) return bytes

  const extendedHeader = Buffer.alloc(18)
  extendedHeader.write('VP8X', 0, 4, 'ascii')
  extendedHeader.writeUInt32LE(10, 4)
  if (types.has('ICCP')) extendedHeader[8] |= 0x20
  if (types.has('ALPH')) extendedHeader[8] |= 0x10
  if (types.has('EXIF')) extendedHeader[8] |= 0x08
  if (types.has('XMP ')) extendedHeader[8] |= 0x04
  if (types.has('ANIM') || types.has('ANMF')) extendedHeader[8] |= 0x02
  for (const [index, dimension] of [[0, width], [3, height]]) {
    const value = dimension - 1
    extendedHeader.writeUIntLE(value & 0xffffff, 12 + index, 3)
  }
  const output = Buffer.concat([bytes.subarray(0, 12), extendedHeader, ...chunks])
  output.writeUInt32LE(output.length - 8, 4)
  if (output.toString('ascii', 12, 16) !== 'VP8X') throw new Error('Could not create the extended WebP header.')
  return output
}

async function getActByAuthor(authorName) {
  const { data, error } = await supabase.from('purity_acts')
    .select('id, author_name, author_color, category, caption, location, image_url, upvotes, source_lang, translations, created_at')
    .eq('author_name', authorName)
    .limit(2)
  if (error) throw error
  if ((data ?? []).length > 1) throw new Error(`More than one live act uses ${authorName}; no duplicate will be added.`)
  return data?.[0] ?? null
}

async function saveActTranslations(act, captionTranslations, locationTranslations) {
  const translations = {
    ...(act.translations && typeof act.translations === 'object' ? act.translations : {}),
    ...captionTranslations,
    ...(act.location ? { locations: locationTranslations } : {}),
  }
  const { data, error } = await supabase.from('purity_acts')
    .update({ translations })
    .eq('id', act.id)
    .eq('caption', act.caption)
    .select('id')
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Error(`The source text changed while refreshing ${act.author_name}.`)
  return translations
}

async function ensureActTranslations(act, post) {
  const sourceLang = locales.includes(act.source_lang) ? act.source_lang : 'es'
  const knownCaptionMap = act.caption === post.caption ? post.translations : undefined
  const knownLocationMap = act.location === post.location ? post.locationTranslations : undefined
  const captionTranslations = await completeMap(act.caption, sourceLang, act.translations, knownCaptionMap)
  const existingLocations = act.translations?.locations
  const locationTranslations = await completeLocationMap(act.location, existingLocations, knownLocationMap)
  const captionSourceMatches = act.translations?.[sourceLang] === act.caption
  const locationSourceMatches = !act.location || existingLocations?.[sourceLang] === act.location
  if (!hasCompleteTranslations(act.translations) || !captionSourceMatches || (act.location && (!hasCompleteTranslations(existingLocations) || !locationSourceMatches))) {
    await saveActTranslations(act, captionTranslations, locationTranslations)
  }
  return { ...act, source_lang: sourceLang, translations: { ...captionTranslations, ...(act.location ? { locations: locationTranslations } : {}) } }
}

async function ensureCommentTranslations(value) {
  const sourceLang = locales.includes(value.source_lang) ? value.source_lang : 'es'
  if (hasCompleteTranslations(value.translations) && value.translations[sourceLang] === value.body) return value
  const translations = await completeMap(value.body, sourceLang, value.translations)
  const { data, error } = await supabase.from('purity_comments')
    .update({ translations })
    .eq('id', value.id)
    .eq('body', value.body)
    .select('id')
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Error(`The source text changed while refreshing comment ${value.id}.`)
  return { ...value, source_lang: sourceLang, translations }
}

async function fetchComments(actIds) {
  if (!actIds.length) return []
  const { data, error } = await supabase.from('purity_comments')
    .select('id, act_id, author_name, author_color, body, source_lang, translations, created_at')
    .in('act_id', actIds)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data ?? []
}

async function insertComment(act, row) {
  assertNoSlop(row.body)
  const { data: existing, error: readError } = await supabase.from('purity_comments')
    .select('id, author_name, body')
    .eq('act_id', act.id)
    .eq('author_name', row.author_name)
    .eq('body', row.body)
    .limit(1)
  if (readError) throw readError
  if (existing?.length) return { id: existing[0].id, inserted: false }

  const createdAt = new Date(new Date(act.created_at).getTime() + row.minutesAfter * 60_000).toISOString()
  const payload = {
    act_id: act.id,
    author_name: row.author_name,
    author_color: row.author_color,
    body: row.body,
    source_lang: row.source_lang,
    translations: row.translations,
    created_at: createdAt,
  }
  const { data, error } = await supabase.from('purity_comments').insert(payload).select('id').single()
  if (error) {
    const { data: afterError } = await supabase.from('purity_comments')
      .select('id')
      .eq('act_id', act.id)
      .eq('author_name', row.author_name)
      .eq('body', row.body)
      .limit(1)
    if (afterError?.length) return { id: afterError[0].id, inserted: false }
    throw error
  }
  await appendWhitelist({ commentIds: [data.id], handles: [row.author_name] })
  return { id: data.id, inserted: true }
}

async function insertAct(post, imageUrl, createdAt) {
  const payload = {
    author_name: post.author_name,
    author_color: post.author_color,
    category: post.category,
    caption: post.caption,
    location: post.location,
    image_url: imageUrl,
    upvotes: post.upvotes,
    created_at: createdAt,
    source_lang: 'es',
    translations: { ...post.translations, locations: post.locationTranslations },
  }
  const { data, error } = await supabase.from('purity_acts').insert(payload).select('id').single()
  if (error) {
    const existing = await getActByAuthor(post.author_name)
    if (existing) return existing.id
    throw error
  }
  await appendWhitelist({ actIds: [data.id], handles: [post.author_name] })
  return data.id
}

async function uploadPhoto(post, workDirectory) {
  const slug = post.author_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const path = `manta-community-2026/${slug}.webp`
  const compressed = await compressPhoto(post.file, workDirectory, slug)
  await retry(async () => {
    const result = await supabase.storage.from(bucket).upload(path, compressed.bytes, {
      contentType: 'image/webp',
      cacheControl: '31536000',
      upsert: true,
    })
    if (result.error) throw result.error
    return result.data
  }, `Upload for ${post.author_name}`)
  const publicUrl = supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
  const response = await retry(async () => {
    const result = await fetch(publicUrl, { method: 'HEAD', signal: AbortSignal.timeout(15_000) })
    if (!result.ok) {
      const error = new Error(`Storage URL returned HTTP ${result.status}.`)
      error.status = result.status
      throw error
    }
    const contentType = result.headers.get('content-type') ?? ''
    if (contentType.toLowerCase().split(';')[0].trim() !== 'image/webp') throw new Error('Storage URL does not serve the expected WebP image.')
    return { status: result.status, contentType }
  }, `Verify for ${post.author_name}`)
  return { publicUrl, path, response, compressed }
}

function report(message) {
  console.log(message)
}

// Read and validate the exact live whitelist format before any database writes.
await loadWhitelist()

const missingFiles = []
for (const post of posts) {
  try { await stat(resolve(sourceDirectory, post.file)) } catch { missingFiles.push(post.file) }
}
if (missingFiles.length) throw new Error(`Expected Manta photos are missing: ${missingFiles.join(', ')}`)
if (posts.some((post) => post.file.toLowerCase().includes('logo'))) {
  throw new Error('The Yeti logo must never be included in the feed manifest.')
}

const currentActs = await retry(async () => {
  const result = await supabase.from('purity_acts')
    .select('id, author_name, author_color, category, caption, location, image_url, upvotes, source_lang, translations, created_at')
    .order('created_at', { ascending: false })
    .limit(1000)
  if (result.error) throw result.error
  return result.data ?? []
}, 'Load current community acts')

const schemaReady = currentActs.every((act) => 'source_lang' in act && 'translations' in act)
if (!schemaReady) throw new Error('Translation columns are not ready on public.purity_acts.')
const initialCommentRows = await fetchComments(currentActs.filter((act) => posts.some((post) => post.author_name === act.author_name)).map((act) => act.id))
if (initialCommentRows.some((row) => !('source_lang' in row) || !('translations' in row))) {
  throw new Error('Translation columns are not ready on public.purity_comments.')
}

const workDirectory = resolve(tmpdir(), `yeti-manta-batch-${process.pid}-${randomUUID()}`)
await (await import('node:fs/promises')).mkdir(workDirectory, { recursive: true })
const finalActIds = []
let insertedActCount = 0
let insertedCommentCount = 0

try {
  for (const [index, post] of posts.entries()) {
    assertNoSlop(post.caption)
    for (const body of post.comments.map((entry) => entry.body)) assertNoSlop(body)

    let act = await getActByAuthor(post.author_name)
    if (!act) {
      const { publicUrl, compressed, response } = await uploadPhoto(post, workDirectory)
      const createdAt = new Date(Date.now() - post.minutesAgo * 60_000).toISOString()
      try {
        const id = await insertAct(post, publicUrl, createdAt)
        act = {
          id,
          author_name: post.author_name,
          author_color: post.author_color,
          category: post.category,
          caption: post.caption,
          location: post.location,
          image_url: publicUrl,
          upvotes: post.upvotes,
          source_lang: 'es',
          translations: { ...post.translations, locations: post.locationTranslations },
          created_at: createdAt,
        }
        insertedActCount += 1
        report(`Added ${post.author_name}: ${Math.round(compressed.compressedBytes / 1024)} KB, ${response.contentType}, HTTP ${response.status}.`)
      } catch (error) {
        throw new Error(`The ${post.author_name} post was not inserted; safe retry is possible: ${error.message}`)
      }
    } else {
      report(`Kept existing ${post.author_name} post.`)
    }

    finalActIds.push(act.id)
    const translatedAct = await ensureActTranslations(act, post)
    const translatedComments = []
    const existingComments = initialCommentRows.filter((row) => row.act_id === act.id)
    for (const existingComment of existingComments) {
      translatedComments.push(await ensureCommentTranslations(existingComment))
    }

    for (const seededComment of post.comments) {
      const { id, inserted } = await insertComment(translatedAct, seededComment)
      if (!translatedComments.some((row) => row.id === id)) {
        translatedComments.push({ ...seededComment, id, act_id: act.id })
      }
      if (inserted) insertedCommentCount += 1
    }
    report(`Checked translations and replies for ${post.author_name} (${index + 1}/10).`)
  }

  const { data: allActs, error: allActError } = await supabase.from('purity_acts')
    .select('id, author_name, image_url, source_lang, translations')
    .in('author_name', posts.map((post) => post.author_name))
  if (allActError) throw allActError
  const finalRows = allActs ?? []
  const rowsByHandle = new Map(finalRows.map((row) => [row.author_name, row]))
  const missingHandles = posts.map((post) => post.author_name).filter((handle) => !rowsByHandle.has(handle))
  if (missingHandles.length || rowsByHandle.size !== 10) {
    throw new Error(`Expected exactly ten unique Manta handles; missing: ${missingHandles.join(', ') || 'none'}.`)
  }
  if (finalRows.length !== 10) throw new Error('Duplicate author handles exist in the ten-photo Manta set.')

  for (const row of finalRows) {
    if (!hasCompleteTranslations(row.translations)) throw new Error(`Translations are incomplete for ${row.author_name}.`)
    const response = await retry(async () => {
      const result = await fetch(row.image_url, { method: 'HEAD', signal: AbortSignal.timeout(15_000) })
      if (!result.ok) {
        const error = new Error(`Image returned HTTP ${result.status}.`)
        error.status = result.status
        throw error
      }
      if (!(result.headers.get('content-type') ?? '').toLowerCase().startsWith('image/')) throw new Error('Image URL returned a non-image response.')
      return result.status
    }, `Verify final photo for ${row.author_name}`)
    report(`Verified ${row.author_name} photo: HTTP ${response}.`)
  }

  const finalComments = await fetchComments(finalRows.map((row) => row.id))
  for (const row of finalComments) {
    if (!hasCompleteTranslations(row.translations)) throw new Error(`Translations are incomplete for comment ${row.id}.`)
  }
  await appendWhitelist({
    actIds: finalRows.map((row) => row.id),
    commentIds: finalComments.map((row) => row.id),
    handles: posts.map((post) => post.author_name),
  })
  const finalWhitelist = await loadWhitelist()
  const missingWhitelistedActs = finalRows.filter((row) => !finalWhitelist.original_act_ids.includes(row.id))
  const missingWhitelistedComments = finalComments.filter((row) => !finalWhitelist.original_comment_ids.includes(row.id))
  if (missingWhitelistedActs.length || missingWhitelistedComments.length) {
    throw new Error('The moderator whitelist is missing one or more authentic Manta IDs.')
  }

  report(`Complete: ${finalRows.length} unique Manta posts, ${finalComments.length} translated comments; ${insertedActCount} posts and ${insertedCommentCount} comments added; all ten photo URLs returned HTTP 200; moderator whitelist synced.`)
} finally {
  await rm(workDirectory, { recursive: true, force: true })
}
