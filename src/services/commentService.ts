import type { RealtimeChannel } from '@supabase/supabase-js'
import { requireSupabase } from '../lib/supabase'
import type { PurityComment } from '../types/purity'

export async function fetchPurityComments(actId: string): Promise<PurityComment[]> {
  const { data, error } = await requireSupabase()
    .from('purity_comments')
    .select('id, act_id, author_name, author_color, body, created_at')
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
}): Promise<PurityComment> {
  const body = input.body.trim()
  if (!body || body.length > 280) throw new Error('Comment must contain 1 to 280 characters.')

  const { data, error } = await requireSupabase()
    .from('purity_comments')
    .insert({
      act_id: input.actId,
      author_name: input.authorName.trim().slice(0, 28),
      author_color: input.authorColor,
      body,
    })
    .select('id, act_id, author_name, author_color, body, created_at')
    .single()

  if (error) throw error
  return data as PurityComment
}

export function subscribeToPurityComments(
  actId: string,
  onInsert: (comment: PurityComment) => void,
): RealtimeChannel {
  return requireSupabase()
    .channel(`purity-comments-${actId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'purity_comments', filter: `act_id=eq.${actId}` },
      (payload) => onInsert(payload.new as PurityComment),
    )
    .subscribe()
}
