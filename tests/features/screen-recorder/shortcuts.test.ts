import assert from "node:assert/strict"
import { test } from "node:test"

import {
  actionFor, ariaShortcut, bindingFromEvent, changedFromDefaults, DEFAULT_SHORTCUTS, findConflict, formatBinding, mergeWithDefaults, SHORTCUT_ACTIONS,
} from "../../../features/screen-recorder/lib/shortcuts.ts"

const press = (key: string, mods: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean } = {}) =>
  ({ key, ctrlKey: !!mods.ctrl, metaKey: !!mods.meta, shiftKey: !!mods.shift, altKey: !!mods.alt })

test("the defaults have no two actions on one key", () => {
  for (const action of SHORTCUT_ACTIONS) assert.equal(findConflict(DEFAULT_SHORTCUTS[action], action, DEFAULT_SHORTCUTS), null, action)
})

test("key presses find their action, modifiers included, and the fixed extras work too", () => {
  assert.equal(actionFor(press("z"), DEFAULT_SHORTCUTS), "addZoom")
  assert.equal(actionFor(press("Z", { ctrl: true }), DEFAULT_SHORTCUTS), "undo")
  assert.equal(actionFor(press("z", { meta: true }), DEFAULT_SHORTCUTS), "undo")
  assert.equal(actionFor(press("Z", { ctrl: true, shift: true }), DEFAULT_SHORTCUTS), "redo")
  assert.equal(actionFor(press("y", { ctrl: true }), DEFAULT_SHORTCUTS), "redo")
  assert.equal(actionFor(press("ArrowLeft", { shift: true }), DEFAULT_SHORTCUTS), "stepBackSecond")
  assert.equal(actionFor(press("Backspace"), DEFAULT_SHORTCUTS), "deleteSelected")
  assert.equal(actionFor(press("+", { shift: true }), DEFAULT_SHORTCUTS), "timelineZoomIn")
  assert.equal(actionFor(press("z", { alt: true }), DEFAULT_SHORTCUTS), null)
  // Limited to some actions (the page leaves the timeline's keys to the timeline).
  assert.equal(actionFor(press("0"), DEFAULT_SHORTCUTS, ["addZoom"]), null)
})

test("rebinding: conflicts are named, reserved keys refused, and only changes are saved", () => {
  assert.deepEqual(findConflict({ key: "c" }, "addZoom", DEFAULT_SHORTCUTS), { type: "configurable", action: "addCut" })
  assert.equal(findConflict({ key: "backspace" }, "addZoom", DEFAULT_SHORTCUTS)?.type, "fixed")
  assert.equal(findConflict({ key: "x" }, "addZoom", DEFAULT_SHORTCUTS), null)
  assert.equal(bindingFromEvent(press("Shift", { shift: true })), null)
  assert.equal(bindingFromEvent(press("Tab")), null)
  assert.deepEqual(bindingFromEvent(press("K", { ctrl: true, shift: true })), { key: "k", ctrl: true, shift: true })
  const config = { ...DEFAULT_SHORTCUTS, addZoom: { key: "x" } }
  assert.deepEqual(changedFromDefaults(config), { addZoom: { key: "x" } })
  assert.equal(actionFor(press("x"), config), "addZoom")
  assert.equal(actionFor(press("z"), config), null)
  // Saved choices merge over the defaults; damaged ones are ignored.
  const merged = mergeWithDefaults({ addZoom: { key: "X" }, addCut: { key: 4 }, nonsense: { key: "q" } })
  assert.deepEqual(merged.addZoom, { key: "x" })
  assert.deepEqual(merged.addCut, DEFAULT_SHORTCUTS.addCut)
  assert.deepEqual(mergeWithDefaults("junk"), DEFAULT_SHORTCUTS)
})

test("bindings read as people write them", () => {
  assert.equal(formatBinding(DEFAULT_SHORTCUTS.redo), "Ctrl + Shift + Z")
  assert.equal(formatBinding(DEFAULT_SHORTCUTS.playPause), "Space")
  assert.equal(formatBinding(DEFAULT_SHORTCUTS.openShortcuts), "?")
  assert.equal(formatBinding(DEFAULT_SHORTCUTS.stepBackSecond), "Shift + ←")
  assert.equal(ariaShortcut(DEFAULT_SHORTCUTS.redo), "Control+Shift+Z")
  assert.equal(ariaShortcut(DEFAULT_SHORTCUTS.stepBack), "ArrowLeft")
})
