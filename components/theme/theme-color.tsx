"use client"

import * as React from "react"
import { usePathname } from "next/navigation"
import { useTheme } from "next-themes"

/** The frame's colour at the top of the window, measured from the rendered app, per theme. */
export const FRAME_COLOR = { light: "#eaeaea", dark: "#0f0f0f" } as const

/**
 * Keeps the browser's bar colour (`<meta name="theme-color">`) in step with the app's theme, not the system's. Without
 * this, a light app on a dark system (or the other way round) got a bar of the wrong colour above it.
 *
 * The tags belong to React (Next renders them from `viewport`), so they're only ever recoloured, never removed or
 * added: removing them made React crash on the next navigation when it went to take them out itself.
 */
export function ThemeColorSync() {
  const { resolvedTheme } = useTheme()
  const pathname = usePathname()
  React.useEffect(() => {
    if (resolvedTheme !== "light" && resolvedTheme !== "dark") return
    const color = FRAME_COLOR[resolvedTheme]
    const paint = () => {
      for (const tag of document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
        if (tag.content !== color) tag.content = color
      }
    }
    paint()
    // Navigation can put fresh copies of the tags back; recolour those too.
    const observer = new MutationObserver(paint)
    observer.observe(document.head, { childList: true })
    return () => observer.disconnect()
  }, [resolvedTheme, pathname])
  return null
}
