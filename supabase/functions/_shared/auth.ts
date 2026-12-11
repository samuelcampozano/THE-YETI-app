import { jsonResponse } from './cors.ts'
import { readSupabaseConfig } from './cerebras.ts'

export type AiAction = 'post' | 'comment' | 'suggest'
export type QuotaState = {
  allowed: boolean
  code?: string
  ledger_id?: number | string
  reset_at?: string
  remaining?: Record<AiAction, number>
}

export type AuthenticatedYeti = {
  user: { id: string; email?: string }
  profile: { handle: string; avatar_color: string }
}

export type AuthResult =
  | { ok: true; yeti: AuthenticatedYeti }
  | { ok: false; response: Response }

export type QuotaResult =
  | { ok: true; quota: QuotaState }
  | { ok: false; response: Response }

function requestLanguage(request: Request) {
  const value = request.headers.get('accept-language')?.toLowerCase() ?? ''
  if (value.startsWith('es')) return 'es'
  if (value.startsWith('fr')) return 'fr'
  if (value.startsWith('pt')) return 'pt'
  return 'en'
}

function localizedMessage(language: string, kind: 'auth' | 'quota' | 'service') {
  const messages = {
    es: {
      auth: 'Inicia sesión para continuar.',
      quota: 'Alcanzaste el límite por ahora. Vuelve después del reinicio.',
      service: 'No pudimos verificar tu cuenta ahora. Inténtalo de nuevo.',
    },
    en: {
      auth: 'Sign in to continue.',
      quota: 'You have reached your limit for now. Try again after it resets.',
      service: 'We could not verify your account right now. Please try again.',
    },
    fr: {
      auth: 'Connecte-toi pour continuer.',
      quota: 'Tu as atteint ta limite pour le moment. Réessaie après sa réinitialisation.',
      service: 'Impossible de vérifier ton compte pour le moment. Réessaie.',
    },
    pt: {
      auth: 'Entre na sua conta para continuar.',
      quota: 'Você atingiu seu limite por enquanto. Tente novamente após a reinicialização.',
      service: 'Não foi possível verificar sua conta agora. Tente novamente.',
    },
  }
  return messages[language as keyof typeof messages]?.[kind] ?? messages.en[kind]
}

function bearerToken(request: Request) {
  const authorization = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim())
  return match?.[1]?.trim() ?? ''
}

export async function requireAuthenticatedUser(request: Request): Promise<AuthResult> {
  const language = requestLanguage(request)
  const token = bearerToken(request)
  if (!token) {
    return { ok: false, response: jsonResponse(request, { error: 'auth_required', message: localizedMessage(language, 'auth') }, 401) }
  }

  let config: ReturnType<typeof readSupabaseConfig>
  try {
    config = readSupabaseConfig()
  } catch {
    return { ok: false, response: jsonResponse(request, { error: 'service_unavailable', message: localizedMessage(language, 'service') }, 503) }
  }

  let userResponse: Response
  try {
    userResponse = await fetch(`${config.url}/auth/v1/user`, {
      headers: { apikey: config.serviceKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(6_000),
    })
  } catch {
    return { ok: false, response: jsonResponse(request, { error: 'service_unavailable', message: localizedMessage(language, 'service') }, 503) }
  }
  if (!userResponse.ok) {
    await userResponse.body?.cancel()
    return { ok: false, response: jsonResponse(request, { error: 'auth_required', message: localizedMessage(language, 'auth') }, 401) }
  }

  const userPayload = await userResponse.json().catch(() => null) as { id?: unknown; email?: unknown } | null
  const userId = typeof userPayload?.id === 'string' ? userPayload.id : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    return { ok: false, response: jsonResponse(request, { error: 'auth_required', message: localizedMessage(language, 'auth') }, 401) }
  }

  const profileQuery = new URL(`${config.url}/rest/v1/yeti_profiles`)
  profileQuery.searchParams.set('select', 'handle,avatar_color')
  profileQuery.searchParams.set('id', `eq.${userId}`)
  let profileResponse: Response
  try {
    profileResponse = await fetch(profileQuery, {
      headers: { apikey: config.serviceKey, Authorization: `Bearer ${config.serviceKey}` },
      signal: AbortSignal.timeout(6_000),
    })
  } catch {
    return { ok: false, response: jsonResponse(request, { error: 'service_unavailable', message: localizedMessage(language, 'service') }, 503) }
  }
  if (!profileResponse.ok) {
    await profileResponse.body?.cancel()
    return { ok: false, response: jsonResponse(request, { error: 'service_unavailable', message: localizedMessage(language, 'service') }, 503) }
  }
  const profileRows = await profileResponse.json().catch(() => []) as Array<{ handle?: unknown; avatar_color?: unknown }>
  const profile = profileRows[0]
  if (typeof profile?.handle !== 'string' || !/^#[0-9a-f]{6}$/i.test(String(profile.avatar_color ?? ''))) {
    return { ok: false, response: jsonResponse(request, { error: 'profile_unavailable', message: localizedMessage(language, 'service') }, 503) }
  }

  return {
    ok: true,
    yeti: {
      user: { id: userId, ...(typeof userPayload?.email === 'string' ? { email: userPayload.email } : {}) },
      profile: { handle: profile.handle, avatar_color: profile.avatar_color as string },
    },
  }
}

async function hashClientIp(request: Request): Promise<string> {
  const config = readSupabaseConfig()
  const cloudflareIp = request.headers.get('cf-connecting-ip')?.trim()
  const forwardedHops = request.headers.get('x-forwarded-for')?.split(',').map((value) => value.trim()).filter(Boolean)
  const clientIp = cloudflareIp || forwardedHops?.at(-1) || 'unknown-client'
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${config.serviceKey}\u0000${clientIp}`))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function enforceAiQuota(request: Request, userId: string, actionType: AiAction): Promise<QuotaResult> {
  const language = requestLanguage(request)
  const zeroCost = !Deno.env.get('CEREBRAS_API_KEY')?.trim()
  let config: ReturnType<typeof readSupabaseConfig>
  let ipHash: string
  try {
    config = readSupabaseConfig()
    ipHash = await hashClientIp(request)
  } catch {
    return { ok: false, response: jsonResponse(request, { error: 'service_unavailable', message: localizedMessage(language, 'service') }, 503) }
  }

  let response: Response
  try {
    response = await fetch(`${config.url}/rest/v1/rpc/consume_ai_quota_v2`, {
      method: 'POST',
      headers: {
        apikey: config.serviceKey,
        Authorization: `Bearer ${config.serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_user_id: userId, p_ip_hash: ipHash, p_action_type: actionType, p_zero_cost: zeroCost }),
      signal: AbortSignal.timeout(5_000),
    })
  } catch {
    return { ok: false, response: jsonResponse(request, { error: 'service_unavailable', message: localizedMessage(language, 'service') }, 503) }
  }
  if (!response.ok) {
    await response.body?.cancel()
    return { ok: false, response: jsonResponse(request, { error: 'service_unavailable', message: localizedMessage(language, 'service') }, 503) }
  }
  let quota = await response.json().catch(() => null) as QuotaState | null
  if (Array.isArray(quota)) quota = quota[0] as QuotaState | undefined ?? null
  if (!quota || typeof quota.allowed !== 'boolean') {
    return { ok: false, response: jsonResponse(request, { error: 'service_unavailable', message: localizedMessage(language, 'service') }, 503) }
  }
  if (!quota.allowed) {
    const code = typeof quota.code === 'string' ? quota.code : 'global_budget_cap'
    return {
      ok: false,
      response: jsonResponse(request, {
        error: code,
        message: localizedMessage(language, 'quota'),
        resetAt: quota.reset_at ?? null,
        remaining: quota.remaining ?? { post: 0, comment: 0, suggest: 0 },
      }, 429),
    }
  }
  return { ok: true, quota }
}

export async function recordAiUsageTokens(
  ledgerId: number | string | undefined,
  model: string,
  promptTokens: number,
  completionTokens: number,
  estimatedCostUsd: number,
): Promise<boolean> {
  if (ledgerId === undefined) return false
  let config: ReturnType<typeof readSupabaseConfig>
  try { config = readSupabaseConfig() } catch { return false }
  try {
    const response = await fetch(`${config.url}/rest/v1/rpc/record_ai_usage_tokens`, {
      method: 'POST',
      headers: {
        apikey: config.serviceKey,
        Authorization: `Bearer ${config.serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        p_ledger_id: ledgerId,
        p_model: model,
        p_prompt_tokens: Math.max(0, Math.floor(promptTokens)),
        p_completion_tokens: Math.max(0, Math.floor(completionTokens)),
        p_estimated_cost_usd: estimatedCostUsd,
      }),
      signal: AbortSignal.timeout(5_000),
    })
    if (!response.ok) {
      await response.body?.cancel()
      return false
    }
    await response.body?.cancel()
    return true
  } catch {
    return false
  }
}

export function estimateCerebrasCost(model: string, promptTokens: number, completionTokens: number) {
  const pricing = model === 'gpt-oss-120b' ? { input: 0.35, output: 0.75 } : { input: 0.99, output: 1.49 }
  const cost = (Math.max(0, promptTokens) * pricing.input + Math.max(0, completionTokens) * pricing.output) / 1_000_000
  return Math.round(cost * 1_000_000) / 1_000_000
}

export function quotaResponseData(quota: QuotaState) {
  return quota.remaining ?? { post: 0, comment: 0, suggest: 0 }
}

export function authServiceError(request: Request, language: string) {
  return jsonResponse(request, {
    error: 'service_unavailable',
    message: localizedMessage(language, 'service'),
  }, 503)
}
