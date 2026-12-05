import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { homeSections, homeTools } from "../../features/dashboard/model/home-tools.ts"
import { isAvailable, tools } from "../../lib/registry/index.ts"

test("every working tool in the registry is on the home page's tool list, once", () => {
  const listed = homeTools.map((tool) => tool.id)
  assert.equal(new Set(listed).size, listed.length, "no tool is listed twice")
  const missing = tools.filter((tool) => isAvailable(tool) && !listed.includes(tool.id)).map((tool) => tool.id)
  assert.deepEqual(missing, [])
})

test("the home page lists only tools that open, each in a section that is shown", () => {
  for (const item of homeTools) {
    const tool = tools.find((entry) => entry.id === item.id)!
    assert.ok(isAvailable(tool), `${item.id} is planned`)
    assert.equal(item.href, tool.route, item.id)
    assert.ok(homeSections.includes(item.section), `${item.id} is in "${item.section}", which isn't a section`)
  }
  assert.equal(new Set(homeSections).size, homeSections.length, "section names are unique")
})

test("the dashboard renders the registry list, not a hand-written one", () => {
  const page = readFileSync(new URL("../../features/dashboard/components/dashboard-page.tsx", import.meta.url), "utf8")
  assert.match(page, /homeTools\.filter\(/)
  assert.match(page, /\{homeTools\.length\} Tools/)
})
