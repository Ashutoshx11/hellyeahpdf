import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { jsonLd, searchDescription, searchTitle, structuredData } from "../../lib/navigation/seo.ts"
import { getWorkspaceRoute, workspaceRoutes } from "../../lib/navigation/workspace-routes.ts"

const indexable = workspaceRoutes.filter((route) => !route.planned && !["/recent-files", "/starred"].includes(route.path))
const fullTitle = (path: string) => {
  const route = getWorkspaceRoute(path)!
  return path === "/dashboard" || route.title.includes("HellYeah") ? searchTitle(route) : `${searchTitle(route)} · HellYeah`
}
type Node = Record<string, unknown> & { offers?: unknown; itemListElement?: { position: number; name: string; item: string }[] }
type Graph = { "@graph": Node[] }

test("every indexable page has its own title and description, short enough not to be cut off", () => {
  const titles = new Set<string>()
  const descriptions = new Set<string>()
  for (const route of indexable) {
    const title = fullTitle(route.path)
    const description = searchDescription(route)
    assert.ok(title.length <= 65, `${route.path} title is ${title.length} characters: ${title}`)
    assert.ok(description.length <= 170, `${route.path} description is ${description.length} characters`)
    assert.ok(!titles.has(title), `duplicate title ${title}`)
    assert.ok(!descriptions.has(description), `duplicate description on ${route.path}`)
    titles.add(title)
    descriptions.add(description)
  }
})

test("tool pages are titled the way people search for them", () => {
  assert.equal(fullTitle("/tools/merge-pdfs"), "Merge PDFs: Free Online, No Uploads · HellYeah")
  assert.equal(fullTitle("/pdf"), "PDF Studio: Free Online Tools · HellYeah")
  assert.match(fullTitle("/dashboard"), /^HellYeah: Free PDF, Image & Video Tools/)
  assert.match(searchDescription(getWorkspaceRoute("/tools/merge-pdfs")!), /Free, private, no sign-up\.$/)
})

test("the home page names the website and who makes it", () => {
  const { "@graph": graph } = structuredData(getWorkspaceRoute("/dashboard")!) as Graph
  assert.deepEqual(graph.map((node) => node["@type"]), ["WebSite", "Organization"])
  assert.equal(graph[0].name, "HellYeah")
})

test("each tool is a free web app with a breadcrumb trail ending at its own page", () => {
  for (const route of indexable.filter((entry) => entry.kind === "tool")) {
    const { "@graph": [app, crumbs] } = structuredData(route) as Graph
    assert.equal(app["@type"], "WebApplication", route.path)
    assert.deepEqual(app.offers, { "@type": "Offer", price: "0", priceCurrency: "USD" })
    assert.ok(app.applicationCategory, route.path)
    assert.ok(!("aggregateRating" in app), "no made-up ratings")
    const trail = crumbs.itemListElement!
    assert.equal(trail[0].item.endsWith("/dashboard"), true)
    assert.equal(trail.at(-1)!.item.endsWith(route.path), true, route.path)
    assert.deepEqual(trail.map((step) => step.position), trail.map((_, index) => index + 1))
  }
  const merge = structuredData(getWorkspaceRoute("/tools/merge-pdfs")!) as Graph
  assert.deepEqual(merge["@graph"][1].itemListElement!.map((step) => step.name), ["Home", "PDF Studio", "Page Management", "Merge PDFs"])
})

test("pages with nothing to describe get no structured data", () => {
  assert.equal(structuredData(getWorkspaceRoute("/about")!), null)
  for (const route of workspaceRoutes.filter((entry) => entry.planned)) assert.equal(structuredData(route), null, route.path)
})

test("structured data can't close its script tag", () => {
  assert.equal(jsonLd({ name: "</script><script>alert(1)</script>" }).includes("<"), false)
})

test("the bare domain sends search engines to the home page for good", () => {
  const config = readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8")
  assert.match(config, /\{ source: "\/", destination: "\/dashboard", permanent: true \}/)
})

test("each tool guide belongs to a working tool page and stays short", async () => {
  const { toolGuides } = await import("../../lib/registry/guides.ts")
  const { getTool, isAvailable } = await import("../../lib/registry/index.ts")
  const entries = Object.entries(toolGuides)
  assert.ok(entries.length >= 20)
  for (const [id, guide] of entries) {
    const tool = getTool(id)
    assert.ok(tool && isAvailable(tool) && tool.route, `${id} is not a working tool with a page`)
    assert.match(guide!.heading, /^How to /, id)
    assert.ok(guide!.steps.length >= 3 && guide!.steps.length <= 5, `${id} has ${guide!.steps.length} steps`)
    assert.ok(guide!.faq.length >= 2 && guide!.faq.length <= 4, `${id} has ${guide!.faq.length} questions`)
    for (const line of [...guide!.steps, ...guide!.faq.flatMap(({ q, a }) => [q, a])]) assert.ok(line.length > 0 && line.length <= 320, `${id}: ${line.slice(0, 40)}`)
  }
})
