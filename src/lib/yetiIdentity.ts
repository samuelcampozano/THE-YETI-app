export type YetiIdentity = {
  name: string
  color: string
}

const IDENTITY_STORAGE_KEY = 'yetipure-identity'
const iceColors = ['#BAE6FD', '#CFFAFE', '#D1FAE5', '#E0E7FF', '#FCE7F3', '#FEF3C7', '#DBEAFE']
const handles = [
  'BrisaYeti',
  'GlacierManta',
  'NieveFria',
  'PicoNevado',
  'LunaPolar',
  'NubeAzul',
  'RayoGlaciar',
  'MareaClara',
  'CopitoLibre',
  'AuroraYeti',
  'RioDeHielo',
  'MontanaMenta',
]

function colorForName(name: string): string {
  let hash = 0
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0
  }
  return iceColors[hash % iceColors.length]
}

function makeIdentity(name?: string): YetiIdentity {
  const handle = name ?? `${handles[Math.floor(Math.random() * handles.length)]}#${Math.floor(Math.random() * 90) + 10}`
  return { name: handle, color: colorForName(handle) }
}

export function createYetiIdentity(): YetiIdentity {
  return makeIdentity()
}

export function getYetiIdentity(): YetiIdentity {
  if (typeof window === 'undefined') return makeIdentity('BrisaYeti#24')
  try {
    const stored = window.localStorage.getItem(IDENTITY_STORAGE_KEY)
    if (stored) {
      const parsed: unknown = JSON.parse(stored)
      if (
        parsed &&
        typeof parsed === 'object' &&
        'name' in parsed &&
        typeof parsed.name === 'string' &&
        parsed.name.trim().length > 0
      ) {
        const name = parsed.name.trim()
        return { name, color: colorForName(name) }
      }
    }
  } catch {
    // Create a fresh local identity if saved data is unavailable or malformed.
  }

  const identity = createYetiIdentity()
  saveIdentity(identity)
  return identity
}

export function renameYetiIdentity(name: string): YetiIdentity {
  const cleanedName = name.trim().replace(/\s+/g, ' ').slice(0, 28)
  const identity = makeIdentity(cleanedName || createYetiIdentity().name)
  saveIdentity(identity)
  return identity
}

export function getYetiColorForName(name: string): string {
  return colorForName(name)
}

function saveIdentity(identity: YetiIdentity): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(IDENTITY_STORAGE_KEY, JSON.stringify(identity))
  } catch {
    // Identity still works for this page view when storage is unavailable.
  }
}
