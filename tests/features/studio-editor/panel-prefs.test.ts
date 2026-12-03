import assert from "node:assert/strict"
import { test } from "node:test"

import { DEFAULT_PREFS, PANEL_MAX, PANEL_MIN, parsePanelPrefs } from "../../../components/studio-editor/panel-prefs.ts"

test("a remembered panel layout is read back, with widths kept in range", () => {
  assert.deepEqual(parsePanelPrefs(JSON.stringify({ swap: true, hideLeft: false, hideRight: true, leftWidth: 333.4, rightWidth: 9999 })),
    { swap: true, hideLeft: false, hideRight: true, leftWidth: 333, rightWidth: PANEL_MAX })
  assert.equal(parsePanelPrefs(JSON.stringify({ leftWidth: 10 })).leftWidth, PANEL_MIN)
})

test("anything that isn't a panel layout falls back to the default", () => {
  assert.deepEqual(parsePanelPrefs(null), DEFAULT_PREFS)
  assert.deepEqual(parsePanelPrefs("{"), DEFAULT_PREFS)
  assert.deepEqual(parsePanelPrefs("null"), DEFAULT_PREFS)
  assert.deepEqual(parsePanelPrefs(JSON.stringify({ swap: "yes", leftWidth: "wide" })), { swap: false, hideLeft: false, hideRight: false, leftWidth: undefined, rightWidth: undefined })
})
