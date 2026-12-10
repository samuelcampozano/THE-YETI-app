const productionOrigin = 'https://samuelcampozano.github.io'

export function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('origin') ?? ''
  const localOrigin = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)
  const allowedOrigin = origin === productionOrigin || localOrigin ? origin : productionOrigin
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Expose-Headers': 'x-cerebras-model, x-cerebras-prompt-tokens, x-cerebras-completion-tokens',
    'Access-Control-Max-Age': '86400',
    'Content-Type': 'application/json; charset=utf-8',
    Vary: 'Origin',
  }
}

export function jsonResponse(
  request: Request,
  body: Record<string, unknown>,
  status = 200,
  usage?: { promptTokens: number; completionTokens: number; model: string },
): Response {
  const headers = new Headers(corsHeaders(request))
  if (usage) {
    headers.set('x-cerebras-prompt-tokens', String(usage.promptTokens))
    headers.set('x-cerebras-completion-tokens', String(usage.completionTokens))
    headers.set('x-cerebras-model', usage.model)
  }
  return new Response(JSON.stringify(body), { status, headers })
}

export function preflightResponse(request: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(request) })
}
