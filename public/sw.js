const CACHE_PREFIX = 'yetipure-shell-v1'
const SHELL_CACHE = `${CACHE_PREFIX}-offline`
const ASSET_CACHE = `${CACHE_PREFIX}-assets`
const scopeUrl = new URL(self.registration.scope)
const shellUrl = new URL('./', scopeUrl)

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE)
    try {
      await cache.add(new Request(shellUrl, { cache: 'reload' }))
    } catch {
      // A temporary network outage should not prevent the next worker from activating.
    }
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys()
    await Promise.all(cacheNames
      .filter((name) => name.startsWith('yetipure-') && !name.startsWith(CACHE_PREFIX))
      .map((name) => caches.delete(name)))
    await self.clients.claim()
  })())
})

function isAppNavigation(request, url) {
  return request.mode === 'navigate' && url.origin === scopeUrl.origin && url.pathname.startsWith(scopeUrl.pathname)
}

function isStaticAsset(request, url) {
  if (request.method !== 'GET' || url.origin !== scopeUrl.origin || !url.pathname.startsWith(scopeUrl.pathname)) return false
  const relativePath = url.pathname.slice(scopeUrl.pathname.length)
  return relativePath.startsWith('assets/')
    || /(?:^|\/)(?:yeti-logo|favicon|og-card)\.png$/.test(relativePath)
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)

  if (isAppNavigation(request, url)) {
    event.respondWith((async () => {
      const shellCache = await caches.open(SHELL_CACHE)
      try {
        const response = await fetch(request)
        if (response.ok) await shellCache.put(request, response.clone())
        return response
      } catch {
        return await shellCache.match(request) ?? await shellCache.match(shellUrl) ?? Response.error()
      }
    })())
    return
  }

  if (isStaticAsset(request, url)) {
    event.respondWith((async () => {
      const assetCache = await caches.open(ASSET_CACHE)
      const cached = await assetCache.match(request)
      const networkUpdate = fetch(request).then((response) => {
        if (response.ok) event.waitUntil(assetCache.put(request, response.clone()))
        return response
      }).catch(() => null)
      if (cached) {
        event.waitUntil(networkUpdate)
        return cached
      }
      return await networkUpdate ?? Response.error()
    })())
  }
})
