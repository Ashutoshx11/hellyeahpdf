"use client"

import * as React from "react"

/**
 * Plays the "develop" reveal (`.develop-in` in globals.css: dither pixels, coarse to fine, from grey to colour) on an
 * element each time a new item shows up in it, such as a screenshot added to a canvas. `ids` lists what is shown;
 * the reveal plays when it gains an id it didn't have, not when one is removed or on the first render.
 */
export function useDevelopOnNew(ref: React.RefObject<HTMLElement | null>, ids: readonly string[], className = "develop-in") {
  const seen = React.useRef<Set<string> | null>(null)
  const key = ids.join("\n")
  React.useEffect(() => {
    const element = ref.current
    const current = new Set(key ? key.split("\n") : [])
    const before = seen.current
    seen.current = current
    if (!element || !before) return
    if (![...current].some((id) => !before.has(id))) return
    element.classList.remove(className)
    void element.offsetWidth // restart the animation
    element.classList.add(className)
    const last = className === "develop-in" ? "develop-tone" : "dither-in"
    const done = (event: AnimationEvent) => { if (event.target === element && event.animationName === last) element.classList.remove(className) }
    element.addEventListener("animationend", done)
    return () => element.removeEventListener("animationend", done)
  }, [ref, key, className])
}
