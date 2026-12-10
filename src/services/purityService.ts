import type { RealtimeChannel } from '@supabase/supabase-js'
import { requireSupabase } from '../lib/supabase'
import type { Language, PurityAct, PurityActInsert, PurityCategory } from '../types/purity'

function isLanguage(value: unknown): value is Language {
  return value === 'es' || value === 'en' || value === 'fr' || value === 'pt'
}

function preservePlaceName(value: string) {
  const normalized = value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  return ['murcielago', 'malecon escenico', 'santa marianita', 'san mateo', 'tarqui', 'manta']
    .some((name) => normalized.includes(name))
}

async function translateInBrowser(
  text: string,
  sourceLang: Language,
  location?: string | null,
): Promise<{ translations: Record<Language, string>; locations: Partial<Record<Language, string>> } | null> {
  const languages: Language[] = ['es', 'en', 'fr', 'pt']
  const translations: Partial<Record<Language, string>> = { [sourceLang]: text }
  const locations: Partial<Record<Language, string>> = {}
  const keepLocation = Boolean(location && preservePlaceName(location))
  if (location) {
    if (keepLocation) Object.assign(locations, Object.fromEntries(languages.map((language) => [language, location])))
    else locations[sourceLang] = location
  }
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 3500)
  try {
    const targets = languages.filter((language) => language !== sourceLang)
    const work = targets.flatMap((language) => [
      requestBrowserTranslation(text, sourceLang, language, controller.signal).then((value) => { translations[language] = value }),
      ...(location && !keepLocation
        ? [requestBrowserTranslation(location, sourceLang, language, controller.signal).then((value) => { locations[language] = value })]
        : []),
    ])
    const results = await Promise.allSettled(work)
    if (results.some((result) => result.status === 'rejected')) return null
    return { translations: translations as Record<Language, string>, locations }
  } catch {
    return null
  } finally {
    window.clearTimeout(timeout)
  }
}

async function requestBrowserTranslation(text: string, sourceLang: Language, language: Language, signal: AbortSignal) {
  const endpoint = new URL('https://api.mymemory.translated.net/get')
  endpoint.searchParams.set('q', text)
  endpoint.searchParams.set('langpair', `${sourceLang}|${language}`)
  const response = await fetch(endpoint, { signal })
  if (!response.ok) throw new Error('Translation unavailable')
  const result = await response.json()
  const value = result.responseData?.translatedText
  if (result.responseStatus !== 200 || typeof value !== 'string' || !value.trim()) throw new Error('Translation unavailable')
  return value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim()
}

async function saveActTranslations(act: PurityAct, fallback: { translations: Record<Language, string>; locations: Partial<Record<Language, string>> }) {
  const { error } = await requireSupabase()
    .from('purity_acts')
    .update({ translations: { ...fallback.translations, locations: fallback.locations } })
    .eq('id', act.id)
    .eq('caption', act.caption)
  if (error) return
}

function requestActTranslations(act: PurityAct) {
  const client = requireSupabase()
  void (async () => {
    const { error } = await client.functions.invoke('translate-content', {
      body: {
        table: 'purity_acts',
        id: act.id,
        text: act.caption,
        location: act.location,
        sourceLang: act.source_lang,
      },
      timeout: 4000,
    })
    if (error) {
      const fallback = await translateInBrowser(act.caption, act.source_lang, act.location)
      if (fallback) await saveActTranslations(act, fallback)
    }
  })().catch(() => undefined)
}

export async function fetchActs(category?: PurityCategory): Promise<PurityAct[]> {
  let query = requireSupabase()
    .from('purity_acts')
    .select('*')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(100)

  if (category) query = query.eq('category', category)

  const { data, error } = await query
  if (error) throw error
  return (data ?? []) as PurityAct[]
}

export async function uploadPurityPhoto(blob: Blob): Promise<string> {
  const client = requireSupabase()
  const extension = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg'
  const path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${extension}`
  const { error } = await client.storage.from('purity-photos').upload(path, blob, {
    contentType: blob.type || 'image/jpeg',
    cacheControl: '31536000',
    upsert: false,
  })
  if (error) throw error
  return client.storage.from('purity-photos').getPublicUrl(path).data.publicUrl
}

export async function createPurityAct(payload: PurityActInsert, language: Language = 'es'): Promise<PurityAct> {
  const sourceLang = isLanguage(payload.source_lang) ? payload.source_lang : language
  const initialTranslations = {
    ...(payload.translations ?? {}),
    [sourceLang]: payload.caption,
    locations: {
      ...(payload.translations?.locations ?? {}),
      ...(payload.location ? { [sourceLang]: payload.location } : {}),
    },
  }
  const { data, error } = await requireSupabase()
    .from('purity_acts')
    .insert({ ...payload, source_lang: sourceLang, translations: initialTranslations })
    .select('*')
    .single()
  if (error) throw error
  const act = data as PurityAct
  requestActTranslations(act)
  return act
}

export async function upvotePurityAct(actId: string): Promise<number> {
  const { data, error } = await requireSupabase().rpc('increment_purity_upvote', { act_id: actId })
  if (error) throw error
  if (typeof data !== 'number') throw new Error('Could not update this act right now.')
  return data
}

export function subscribeToPurityActs(
  onInsert: (act: PurityAct) => void,
  onUpdate: (act: PurityAct) => void,
): RealtimeChannel {
  return requireSupabase()
    .channel('purity-acts-live')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'purity_acts' }, (payload) => {
      onInsert(payload.new as PurityAct)
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'purity_acts' }, (payload) => {
      onUpdate(payload.new as PurityAct)
    })
    .subscribe()
}
