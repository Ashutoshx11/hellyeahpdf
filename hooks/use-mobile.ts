import * as React from "react"

const MOBILE_BREAKPOINT = 768
const MOBILE_QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

function subscribeToMobileBreakpoint(callback: () => void) {
  const query = window.matchMedia(MOBILE_QUERY)
  query.addEventListener("change", callback)
  return () => query.removeEventListener("change", callback)
}

function getMobileSnapshot() {
  return window.matchMedia(MOBILE_QUERY).matches
}

function getServerMobileSnapshot() {
  return false
}

export function useIsMobile() {
  return React.useSyncExternalStore(
    subscribeToMobileBreakpoint,
    getMobileSnapshot,
    getServerMobileSnapshot
  )
}


/** Width from which the workspace rail and sidebar dock beside the page; keep in sync with `dock:` in globals.css. */
export const SHELL_DOCK_BREAKPOINT = 1100
const SHELL_DRAWER_QUERY = `(max-width: ${SHELL_DOCK_BREAKPOINT - 0.02}px)`

function subscribeToShellBreakpoint(callback: () => void) {
  const query = window.matchMedia(SHELL_DRAWER_QUERY)
  query.addEventListener("change", callback)
  return () => query.removeEventListener("change", callback)
}

/** True when the workspace navigation should be a drawer rather than docked: below 1100 CSS px. */
export function useIsShellDrawer() {
  return React.useSyncExternalStore(subscribeToShellBreakpoint, () => window.matchMedia(SHELL_DRAWER_QUERY).matches, getServerMobileSnapshot)
}
