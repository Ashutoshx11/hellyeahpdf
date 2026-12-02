import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { hubTools, workspaceRoutes } from "../../lib/navigation/workspace-routes.ts"

const dispatcher = readFileSync(new URL("../../app/(workspace)/_components/workspace-page.tsx", import.meta.url), "utf8")
// Every quoted path in the dispatcher: `route.path === "/…"` checks, path lists and the page-tool set.
const builtPaths = new Set([...dispatcher.matchAll(/"(\/[a-z0-9/-]+)"/g)].map((match) => match[1]))

test("a route is marked planned exactly when no page is built for it", () => {
  // Studio pages are always built (a planned studio lists its roadmap); everything else is checked below.
  const wrong = workspaceRoutes.filter((route) => route.kind !== "studio").filter((route) => {
    const hasPage = builtPaths.has(route.path) || hubTools(route).length > 0
    return hasPage === Boolean(route.planned)
  })
  assert.deepEqual(wrong.map((route) => route.path), [])
})

test("hub pages only link to working tools", () => {
  const pageManagement = workspaceRoutes.find((route) => route.path === "/tools/page-management")!
  assert.equal(hubTools(pageManagement).length, 24)
  for (const route of workspaceRoutes) {
    assert.ok(hubTools(route).every((tool) => !tool.planned && builtPaths.has(tool.path)), route.path)
  }
})
