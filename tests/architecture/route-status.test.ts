import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { hubTools, workspaceRoutes } from "../../lib/navigation/workspace-routes.ts"

const dispatcher = readFileSync(new URL("../../app/(workspace)/_components/workspace-page.tsx", import.meta.url), "utf8")
const builtPaths = new Set([...dispatcher.matchAll(/"(\/(?:tools\/[a-z-]+|dashboard))"/g)].map((match) => match[1]))

test("a route is marked planned exactly when no page is built for it", () => {
  const wrong = workspaceRoutes.filter((route) => {
    const hasPage = builtPaths.has(route.path) || hubTools(route).length > 0
    return hasPage === Boolean(route.planned)
  })
  assert.deepEqual(wrong.map((route) => route.path), [])
})

test("hub pages only link to working tools", () => {
  const pageManagement = workspaceRoutes.find((route) => route.path === "/tools/page-management")!
  assert.equal(hubTools(pageManagement).length, 10)
  for (const route of workspaceRoutes) {
    assert.ok(hubTools(route).every((tool) => !tool.planned && builtPaths.has(tool.path)), route.path)
  }
})
