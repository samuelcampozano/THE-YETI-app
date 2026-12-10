import type { RealtimeChannel } from '@supabase/supabase-js'
import { requireSupabase } from '../lib/supabase'
import { PurityServiceError } from './purityService'
import type { Language, PurityComment } from '../types/purity'

function isLanguage(value: unknown): value is Language {
  return value === 'es' || value === 'en' || value === 'fr' || value === 'pt'
}

export async function fetchPurityComments(actId: string): Promise<PurityComment[]> {
  const { data, error } = await requireSupabase()
    .from('purity_comments')
    .select('id, act_id, author_name, author_color, body, source_lang, translations, user_id, created_at')
    .eq('act_id', actId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(100)

  if (error) throw error
  return (data ?? []) as PurityComment[]
}

export async function deletePurityComment(commentId: string): Promise<void> {
  const { error } = await requireSupabase().from('purity_comments').delete().eq('id', commentId)
  if (error) throw error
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

  const { data, error } = await requireSupabase().functions.invoke('publish-purity-comment', {
    body: {
      actId: input.actId,
      authorName: input.authorName.trim().slice(0, 28),
      authorColor: input.authorColor,
      body,
      sourceLang,
    },
    timeout: 12_000,
    headers: { 'Accept-Language': sourceLang },
  })
  if (error) {
    const context = (error as { context?: unknown }).context
    let status: number | undefined
    let message = ''
    let errorCode = ''
    if (context && typeof context === 'object' && 'status' in context) {
      status = Number((context as Response).status) || undefined
      try {
        const payload = await (context as Response).json() as { message?: unknown; error?: unknown }
        if (typeof payload.message === 'string') message = payload.message
        if (typeof payload.error === 'string') errorCode = payload.error
      } catch { /* Keep the localized client fallback. */ }
    }
    const code = status === 422 || errorCode === 'rejected'
      ? 'rejected'
      : status === 429 || errorCode === 'rate_limited'
        ? 'rate_limited'
        : 'unavailable'
    throw new PurityServiceError(message, code, status)
  }
  const comment = (data as { comment?: PurityComment } | null)?.comment
  if (!comment?.id) throw new PurityServiceError('', 'unavailable')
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
