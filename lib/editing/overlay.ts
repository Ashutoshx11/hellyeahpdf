/**
 * Whether an editor's single-key shortcuts should stand aside because a dialog, popover or menu is open: the key
 * was pressed inside one or on the button that opened it, or a modal one is showing (focus may have fallen back to
 * the page behind it).
 */

const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"], [data-radix-popper-content-wrapper], [aria-haspopup][aria-expanded="true"]'
const MODAL = '[aria-modal="true"]'

type Closest = { closest: (selectors: string) => unknown }
type Finder = { querySelector: (selectors: string) => unknown }

export function overlayOpen(target: EventTarget | null, root: Finder | null = typeof document === "undefined" ? null : document): boolean {
  const element = target as Partial<Closest> | null
  if (element && typeof element.closest === "function" && element.closest(OVERLAY)) return true
  return Boolean(root?.querySelector(MODAL))
}
