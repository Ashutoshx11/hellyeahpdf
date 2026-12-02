/* Hell Yeah PDF offline support. Generated into public/sw.js by scripts/build-service-worker.mjs. */
/* global self, caches, clients, BroadcastChannel */

// Replaced at build time with Next's BUILD_ID and the exact files of that build.
const BUILD = "__HYP_BUILD__"
const PRECACHE = "__HYP_PRECACHE__"
const CACHE = `hyp-${BUILD}`
const channel = new BroadcastChannel("hyp-offline")

function broadcast(message) {
  channel.postMessage({ build: BUILD, ...message })
}

// One consistent build per cache: every file is fetched fresh (no HTTP cache) and the install fails if
// any is missing, so a half-saved build is never reported as ready.
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    let done = 0
    broadcast({ type: "progress", done, total: PRECACHE.length })
    try {
      for (let index = 0; index < PRECACHE.length; index += 6) {
        await Promise.all(PRECACHE.slice(index, index + 6).map(async (url) => {
          const response = await fetch(url, { cache: "no-store", credentials: "same-origin" })
          if (!response.ok || response.redirected) throw new Error(`${url} → ${response.status}`)
          await cache.put(url, response)
          done += 1
        }))
        broadcast({ type: "progress", done, total: PRECACHE.length })
      }
    } catch (error) {
      await caches.delete(CACHE)
      broadcast({ type: "failed", message: String(error && error.message || error) })
      throw error
    }
  })())
})

// Older builds are removed only when this build takes over, which happens after every tab using an
// older build has closed (or the user chose "Update"), so a running job never loses its files.
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith("hyp-") && name !== CACHE) await caches.delete(name)
    await clients.claim()
    broadcast({ type: "ready" })
  })())
})

self.addEventListener("message", (event) => {
  if (event.data?.type === "status") event.source?.postMessage({ type: "status", build: BUILD, files: PRECACHE.length })
  if (event.data?.type === "update") self.skipWaiting()
})

function decodedPath(url) {
  try {
    return decodeURIComponent(url.pathname)
  } catch {
    return url.pathname
  }
}

function isRscRequest(request, url) {
  return request.headers.get("RSC") === "1" || url.searchParams.has("_rsc")
}

self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== self.location.origin) return
  // Analytics and other server endpoints are never cached or answered offline.
  if (url.pathname.startsWith("/_vercel/") || url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return

  if (request.mode === "navigate") {
    // Online: always the live build. Offline: the saved page, or the dashboard for unknown paths.
    event.respondWith((async () => {
      try {
        return await fetch(request)
      } catch {
        const cache = await caches.open(CACHE)
        const path = url.pathname === "/" ? "/dashboard" : url.pathname.replace(/\/$/, "")
        return (await cache.match(path)) || (await cache.match("/dashboard")) || Response.error()
      }
    })())
    return
  }

  // Client-side navigation data isn't saved; when offline Next falls back to a full page load, served above.
  if (isRscRequest(request, url)) return

  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    // Files are saved under their plain path; the page may ask for the same file percent-encoded
    // (the route chunk under "[...slug]" is requested as "%5B...slug%5D").
    const cached = (await cache.match(url.pathname)) || (await cache.match(decodedPath(url)))
    if (cached) return cached
    return fetch(request)
  })())
})
