// HellYeah's entry point for BusyTeX's worker (copied to /latex/<version>/ by scripts/sync-latex-assets.mjs).
// kpathsea asks this site for every TeX file it can't find locally, including the many it only probes for, and each
// miss would be a network round trip. tl-index.txt.gz lists every file under tl/, so a request for anything else
// is answered "not found" here, without the network. If the index can't be loaded, every lookup goes to the network.
"use strict"

let served = null
const indexReady = fetch("tl-index.txt.gz")
  .then((response) => {
    if (!response.ok || !response.body) throw new Error(String(response.status))
    return new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).text()
  })
  .then((text) => { served = new Set(text.split("\n")) })
  .catch(() => { served = null })

const NetworkRequest = self.XMLHttpRequest
const ON_DEMAND = /\/tl\/(\d+)\/([^/?#]+)$/

class IndexedRequest extends NetworkRequest {
  open(method, url, ...rest) {
    this.notServed = false
    const match = served && ON_DEMAND.exec(new URL(url, self.location.href).pathname)
    if (match) {
      const name = decodeURIComponent(match[2])
      this.notServed = !served.has(`${match[1]}/${name}`) && !served.has(name)
    }
    if (!this.notServed) super.open(method, url, ...rest)
  }
  send(body) { if (!this.notServed) super.send(body) }
  get status() { return this.notServed ? 404 : super.status }
  get response() { return this.notServed ? null : super.response }
  get timeout() { return super.timeout }
  set timeout(value) { if (!this.notServed) super.timeout = value }
}
self.XMLHttpRequest = IndexedRequest

importScripts("busytex_worker.js")

// Hold messages until the index has loaded (it is small, and loads while the engine downloads).
const handle = self.onmessage
self.onmessage = (event) => { indexReady.then(() => handle.call(self, event)) }
