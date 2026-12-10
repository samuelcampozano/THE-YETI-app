import type { RealtimeChannel } from '@supabase/supabase-js'
import { requireSupabase } from '../lib/supabase'
import type { Language, PurityComment } from '../types/purity'

function isLanguage(value: unknown): value is Language {
  return value === 'es' || value === 'en' || value === 'fr' || value === 'pt'
}

async function translateInBrowser(text: string, sourceLang: Language): Promise<Record<Language, string> | null> {
  const languages: Language[] = ['es', 'en', 'fr', 'pt']
  const translations: Partial<Record<Language, string>> = { [sourceLang]: text }
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 3500)
  try {
    const results = await Promise.allSettled(languages.filter((language) => language !== sourceLang).map(async (language) => {
      const endpoint = new URL('https://api.mymemory.translated.net/get')
      endpoint.searchParams.set('q', text)
      endpoint.searchParams.set('langpair', `${sourceLang}|${language}`)
      const response = await fetch(endpoint, { signal: controller.signal })
      if (!response.ok) throw new Error('Translation unavailable')
      const result = await response.json()
      const value = result.responseData?.translatedText
      if (result.responseStatus !== 200 || typeof value !== 'string' || !value.trim()) throw new Error('Translation unavailable')
      translations[language] = value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim()
    }))
    if (results.some((result) => result.status === 'rejected')) return null
    return translations as Record<Language, string>
  } catch {
    return null
  } finally {
    window.clearTimeout(timeout)
  }
}

async function saveCommentTranslations(comment: PurityComment, translations: Record<Language, string>) {
  const { error } = await requireSupabase()
    .from('purity_comments')
    .update({ translations })
    .eq('id', comment.id)
    .eq('body', comment.body)
  if (error) return
}

function requestCommentTranslations(comment: PurityComment) {
  const client = requireSupabase()
  void (async () => {
    const { error } = await client.functions.invoke('translate-content', {
      body: {
        table: 'purity_comments',
        id: comment.id,
        text: comment.body,
        sourceLang: comment.source_lang,
      },
      timeout: 4000,
    })
    if (error) {
      const fallback = await translateInBrowser(comment.body, comment.source_lang)
      if (fallback) await saveCommentTranslations(comment, fallback)
    }
  })().catch(() => undefined)
}

export async function fetchPurityComments(actId: string): Promise<PurityComment[]> {
  const { data, error } = await requireSupabase()
    .from('purity_comments')
    .select('id, act_id, author_name, author_color, body, source_lang, translations, created_at')
    .eq('act_id', actId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(100)

  if (error) throw error
  return (data ?? []) as PurityComment[]
}

export async function countPurityComments(actId: string): Promise<number> {
  const { count, error } = await requireSupabase()
    .from('purity_comments')
    .select('id', { count: 'exact', head: true })
    .eq('act_id', actId)

  if (error) throw error
  return count ?? 0
}

export async function createPurityComment(input: {
  actId: string
  authorName: string
  authorColor: string
  body: string
  sourceLang?: Language
}): Promise<PurityComment> {
  const body = input.body.trim()
  if (!body || body.length > 280) throw new Error('Comment must contain 1 to 280 characters.')
  const sourceLang = isLanguage(input.sourceLang) ? input.sourceLang : 'es'

  const { data, error } = await requireSupabase()
    .from('purity_comments')
    .insert({
      act_id: input.actId,
      author_name: input.authorName.trim().slice(0, 28),
      author_color: input.authorColor,
      body,
      source_lang: sourceLang,
      translations: { [sourceLang]: body },
    })
    .select('id, act_id, author_name, author_color, body, source_lang, translations, created_at')
    .single()

  if (error) throw error
  const comment = data as PurityComment
  requestCommentTranslations(comment)
  return comment
}

export function subscribeToPurityComments(
  actId: string,
  onInsert: (comment: PurityComment) => void,
  onUpdate?: (comment: PurityComment) => void,
): RealtimeChannel {
  return requireSupabase()
    .channel(`purity-comments-${actId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'purity_comments', filter: `act_id=eq.${actId}` },
      (payload) => onInsert(payload.new as PurityComment),
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'purity_comments', filter: `act_id=eq.${actId}` },
      (payload) => onUpdate?.(payload.new as PurityComment),
    )
    .subscribe()
}
