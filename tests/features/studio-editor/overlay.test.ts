import assert from "node:assert/strict"
import { test } from "node:test"

import { overlayOpen } from "../../../lib/editing/overlay.ts"

// Stand-ins for DOM nodes: `closest` finds an ancestor matching the selector list, `querySelector` finds a modal.
const node = (inside: string | null) => ({ closest: (selectors: string) => (inside && selectors.split(", ").includes(inside) ? {} : null) }) as unknown as EventTarget
const page = (modal: boolean) => ({ querySelector: (selector: string) => (modal && selector === '[aria-modal="true"]' ? {} : null) })

test("editor shortcuts stand aside inside a dialog, popover or menu", () => {
  assert.equal(overlayOpen(node('[role="dialog"]'), page(false)), true)
  assert.equal(overlayOpen(node('[role="menu"]'), page(false)), true)
  assert.equal(overlayOpen(node("[data-radix-popper-content-wrapper]"), page(false)), true)
  // Focus still on the button that opened a popover.
  assert.equal(overlayOpen(node('[aria-haspopup][aria-expanded="true"]'), page(false)), true)
})

test("editor shortcuts stand aside while a modal dialog is open, wherever focus is", () => {
  assert.equal(overlayOpen(node(null), page(true)), true)
  assert.equal(overlayOpen(null, page(true)), true)
  // The window itself (no closest) with nothing open: shortcuts work.
  assert.equal(overlayOpen({} as EventTarget, page(false)), false)
  assert.equal(overlayOpen(node(null), page(false)), false)
  assert.equal(overlayOpen(node(null), null), false)
})
