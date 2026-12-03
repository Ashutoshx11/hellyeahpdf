import type { Page } from "@playwright/test"

/**
 * WCAG contrast of what's on screen, measured from computed styles (axe gives up on most of the app: the noise
 * texture and the layered workspace surfaces read as "overlapping" to it).
 *
 * Every visible text element and Lucide icon in the viewport is checked against the background it's painted on: the
 * colours of the layers under it (from `elementsFromPoint`, falling back to its ancestors) blended down to the first
 * opaque one, with opacity and translucent colours taken into account. Text needs 4.5:1 (3:1 when large); icons 3:1.
 * Text on a gradient (the timelines' clips) is checked against both ends of the gradient.
 */

export type ContrastFailure = { kind: "text" | "icon"; text: string; selector: string; fg: string; bg: string; ratio: number; need: number }

export async function contrastFailures(page: Page, scope = "body"): Promise<ContrastFailure[]> {
  return page.evaluate((scope) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 1, height: 1 })
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!
    const cache = new Map<string, number[]>()
    /** Any CSS colour as [r, g, b, a] (0–255, a 0–1), via the canvas so oklch(), color-mix() and friends work. */
    const rgba = (css: string) => {
      let value = cache.get(css)
      if (!value) {
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = "rgba(0,0,0,0)"
        ctx.fillStyle = css
        ctx.fillRect(0, 0, 1, 1)
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
        value = [r, g, b, a / 255]
        cache.set(css, value)
      }
      return value
    }
    const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1)
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
    }
    const ratio = (a: number[], b: number[]) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
      return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100
    }
    const opacities = new Map<Element, number>()
    const opacityOf = (element: Element | null): number => {
      if (!element) return 1
      let value = opacities.get(element)
      if (value === undefined) opacities.set(element, (value = Number(getComputedStyle(element).opacity) * opacityOf(element.parentElement)))
      return value
    }
    const css = (c: number[]) => `rgb(${c.slice(0, 3).map(Math.round).join(" ")})`

    /** The layers painted under `element` at (x, y): background colours, or both ends of a gradient. */
    function backgrounds(element: Element, x: number, y: number): number[][] {
      const stack = document.elementsFromPoint(x, y)
      const start = stack.findIndex((node) => node === element || node.contains(element))
      const layers: Element[] = start >= 0 ? stack.slice(start) : []
      if (start < 0) for (let node: Element | null = element; node; node = node.parentElement) layers.push(node)
      const fills: number[][][] = []
      for (const node of layers) {
        const style = getComputedStyle(node)
        const opacity = opacityOf(node)
        if (style.backgroundImage.includes("url(") && !node.classList.contains("bg-noise")) return []
        const gradient = style.backgroundImage.startsWith("linear-gradient") ? style.backgroundImage.match(/(?:rgba?|oklab|oklch|color)\([^)]*\)/g) : null
        if (gradient && gradient.length >= 2) {
          const ends = [gradient[0], gradient[gradient.length - 1]].map((c) => { const v = rgba(c); return [v[0], v[1], v[2], v[3] * opacity] })
          fills.push(ends)
          if (ends.every((c) => c[3] >= 0.99)) break
          continue
        }
        const color = rgba(style.backgroundColor)
        if (color[3] === 0) continue
        const fill = [color[0], color[1], color[2], color[3] * opacity]
        fills.push([fill])
        if (fill[3] >= 0.99) break
      }
      // Blend from the bottom up; a gradient layer forks the result into its two ends.
      let results: number[][] = [[255, 255, 255, 1]]
      for (const layer of fills.reverse()) results = layer.flatMap((fill) => results.map((under) => over(fill, under)))
      return results
    }

    // Decorative layers (button fills, overlays) ignore the pointer; let elementsFromPoint see them while measuring.
    const hittable = document.createElement("style")
    hittable.textContent = "* { pointer-events: auto !important }"
    document.head.append(hittable)
    const root = document.querySelector(scope) ?? document.body
    const failures: { kind: "text" | "icon"; text: string; selector: string; fg: string; bg: string; ratio: number; need: number }[] = []
    const candidates = [...root.querySelectorAll<HTMLElement | SVGElement>("*")].filter((element) => {
      if (element instanceof SVGElement) return element.tagName === "svg" && element.classList.contains("lucide")
      return [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())
    })
    for (const element of candidates) {
      const rect = element.getBoundingClientRect()
      if (rect.width < 2 || rect.height < 2) continue
      if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      const x = rect.left + Math.min(rect.width / 2, 12)
      const y = rect.top + rect.height / 2
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
      // Scrolled out of a clipping container (a list's overflow): not on screen.
      let clipped = false
      for (let node = element.parentElement; node && !clipped; node = node.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(node)
        if (overflowX === "visible" && overflowY === "visible") continue
        const box = node.getBoundingClientRect()
        clipped = x < box.left || x > box.right || y < box.top || y > box.bottom
      }
      if (clipped) continue
      // Inactive controls are exempt (WCAG 1.4.3), as is text nobody can see (sr-only, clipped).
      if (element.closest("[disabled], [aria-disabled=true], .sr-only, [data-contrast-exempt]")) continue
      const style = getComputedStyle(element)
      const icon = element instanceof SVGElement
      const raw = rgba(icon ? (style.stroke !== "none" && !style.stroke.startsWith("url") ? style.stroke : style.color) : style.color)
      const alpha = raw[3] * opacityOf(element)
      if (alpha < 0.05) continue
      const size = parseFloat(style.fontSize)
      const bold = Number(style.fontWeight) >= 700
      const need = icon || size >= 24 || (bold && size >= 18.66) ? 3 : 4.5
      for (const bg of backgrounds(element, x, y)) {
        if (!bg) continue
        const fg = over([raw[0], raw[1], raw[2], alpha], bg)
        const value = ratio(fg, bg)
        if (value + 0.005 < need) {
          const id = element.id ? `#${element.id}` : ""
          const label = element.getAttribute("aria-label") ?? element.closest("[aria-label]")?.getAttribute("aria-label") ?? ""
          failures.push({ kind: icon ? "icon" : "text", text: (icon ? `icon in "${label}"` : element.textContent!.trim()).slice(0, 60), selector: `${element.tagName.toLowerCase()}${id}.${String(element.getAttribute("class") ?? "").split(" ").slice(0, 6).join(".")}`, fg: css(fg), bg: css(bg), ratio: value, need })
          break
        }
      }
    }
    hittable.remove()
    return failures
  }, scope)
}
