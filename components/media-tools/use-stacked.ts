"use client"

import * as React from "react"

/**
 * Whether a studio editor is stacked (narrower than the kit's `@4xl` container width), so a page can move its
 * timeline from under the three columns to just under the canvas. Put the returned `probe` on an element that only
 * shows from `@4xl` up (`hidden @4xl:block`) inside the editor's container.
 */
export function useStacked() {
  const [stacked, setStacked] = React.useState(false)
  const observer = React.useRef<ResizeObserver | null>(null)
  const probe = React.useCallback((element: HTMLSpanElement | null) => {
    observer.current?.disconnect()
    observer.current = null
    if (!element) return
    const check = () => setStacked(element.offsetWidth === 0)
    check()
    observer.current = new ResizeObserver(check)
    observer.current.observe(element)
  }, [])
  return { probe, stacked }
}
