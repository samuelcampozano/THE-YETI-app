import type { RealtimeChannel } from '@supabase/supabase-js'
import { requireSupabase } from '../lib/supabase'
import type { Language, PurityAct, PurityCategory } from '../types/purity'

export type CreatePurityActInput = {
  author_name: string
  author_color: string
  category: PurityCategory
  caption: string
  location?: string | null
  imageBase64: string
  thumbnailBase64: string
}

export type PurityActSuggestion = {
  approved: boolean
  category: PurityCategory
  suggestedCaption: string
  rejectionReason: string
  latencyMs?: number
}

export type PurityUpvoteResult = { liked: boolean; upvotes: number }
export type AiCapabilities = { aiEnabled: boolean; mode: 'cerebras' | 'deterministic' }

const capabilityCacheMs = 30_000
let capabilityCache: { value: AiCapabilities; expiresAt: number } | null = null
let capabilityRequest: Promise<AiCapabilities> | null = null

export type PurityServiceErrorCode = 'rejected' | 'rate_limited' | 'unavailable'

export class PurityServiceError extends Error {
  readonly code: PurityServiceErrorCode
  readonly status?: number

  constructor(
    message: string,
    code: PurityServiceErrorCode,
    status?: number,
  ) {
    super(message)
    this.code = code
    this.status = status
    this.name = 'PurityServiceError'
  }
}

function isLanguage(value: unknown): value is Language {
  return value === 'es' || value === 'en' || value === 'fr' || value === 'pt'
}

export async function fetchAiCapabilities(refresh = false): Promise<AiCapabilities> {
  if (!refresh && capabilityCache && capabilityCache.expiresAt > Date.now()) return capabilityCache.value
  if (capabilityRequest) return capabilityRequest

  const request = async (): Promise<AiCapabilities> => {
    const url = import.meta.env.VITE_SUPABASE_URL?.trim()
    const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY)?.trim()
    if (!url || !key) return { aiEnabled: false, mode: 'deterministic' }
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/functions/v1/suggest-purity-act`, {
        method: 'GET',
        headers: { apikey: key, Accept: 'application/json' },
        signal: AbortSignal.timeout(4_000),
      })
      if (!response.ok) return { aiEnabled: false, mode: 'deterministic' }
      const payload: unknown = await response.json()
      if (!payload || typeof payload !== 'object') return { aiEnabled: false, mode: 'deterministic' }
      const result = payload as { aiEnabled?: unknown; mode?: unknown }
      const aiEnabled = result.aiEnabled === true && result.mode === 'cerebras'
      return { aiEnabled, mode: aiEnabled ? 'cerebras' : 'deterministic' }
    } catch {
      return { aiEnabled: false, mode: 'deterministic' }
    }
  }

  capabilityRequest = request()
  try {
    const value = await capabilityRequest
    capabilityCache = { value, expiresAt: Date.now() + capabilityCacheMs }
    return value
  } finally {
    capabilityRequest = null
  }
}

async function parseFunctionError(error: unknown): Promise<PurityServiceError> {
  const context = (error as { context?: unknown } | null)?.context
  let status: number | undefined
  let payload: Record<string, unknown> = {}
  if (context && typeof context === 'object' && 'status' in context) {
    status = Number((context as Response).status) || undefined
    if (typeof (context as Response).json === 'function') {
      try {
        const value: unknown = await (context as Response).json()
        if (value && typeof value === 'object') payload = value as Record<string, unknown>
      } catch {
        payload = {}
      }
    }
  }

  const responseCode = String(payload.error ?? payload.code ?? '')
  const code: PurityServiceErrorCode = status === 422 || responseCode === 'rejected'
    ? 'rejected'
    : status === 429 || responseCode === 'rate_limited'
      ? 'rate_limited'
      : 'unavailable'
  const message = typeof payload.message === 'string' && payload.message.trim()
    ? payload.message.trim()
    : ''
  return new PurityServiceError(message, code, status)
}

async function invokeFunction<T>(name: string, body: Record<string, unknown>, timeoutMs = 12_000, language: Language = 'en'): Promise<T> {
  const { data, error } = await requireSupabase().functions.invoke(name, {
    body,
    timeout: timeoutMs,
    headers: { 'Accept-Language': language },
  })
  if (error) throw await parseFunctionError(error)
  if (!data || typeof data !== 'object') throw new PurityServiceError('', 'unavailable')
  return data as T
}

export async function suggestPurityAct(thumbnailBase64: string, language: Language): Promise<PurityActSuggestion> {
  const result = await invokeFunction<PurityActSuggestion>('suggest-purity-act', {
    thumbnailBase64,
    lang: isLanguage(language) ? language : 'es',
  }, 7_000, language)
  if (typeof result.approved !== 'boolean' || typeof result.suggestedCaption !== 'string') {
    throw new PurityServiceError('', 'unavailable')
  }
  return result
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

export async function createPurityAct(input: CreatePurityActInput, language: Language = 'es'): Promise<PurityAct> {
  const sourceLang = isLanguage(language) ? language : 'es'
  const result = await invokeFunction<{ act: PurityAct }>('publish-purity-act', {
    imageBase64: input.imageBase64,
    thumbnailBase64: input.thumbnailBase64,
    authorName: input.author_name.trim().slice(0, 28),
    authorColor: input.author_color,
    category: input.category,
    caption: input.caption.trim(),
    location: input.location?.trim() || null,
    sourceLang,
  }, 20_000, sourceLang)
  if (!result.act?.id) throw new PurityServiceError('', 'unavailable')
  return result.act
}

export async function upvotePurityAct(actId: string): Promise<PurityUpvoteResult> {
  const { data, error } = await requireSupabase().rpc('toggle_purity_upvote', { p_act_id: actId })
  if (error) throw error
  if (!data || typeof data !== 'object') throw new Error('Could not update this act right now.')
  const result = data as Record<string, unknown>
  if (typeof result.liked !== 'boolean' || typeof result.upvotes !== 'number') {
    throw new Error('Could not update this act right now.')
  }
  return { liked: result.liked, upvotes: result.upvotes }
}

export async function deletePurityAct(actId: string): Promise<void> {
  const { error } = await requireSupabase().from('purity_acts').delete().eq('id', actId)
  if (error) throw error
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
