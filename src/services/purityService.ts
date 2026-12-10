import type { RealtimeChannel } from '@supabase/supabase-js'
import { requireSupabase } from '../lib/supabase'
import type { PurityAct, PurityActInsert, PurityCategory } from '../types/purity'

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

export async function createPurityAct(payload: PurityActInsert): Promise<PurityAct> {
  const { data, error } = await requireSupabase()
    .from('purity_acts')
    .insert(payload)
    .select('*')
    .single()
  if (error) throw error
  return data as PurityAct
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
