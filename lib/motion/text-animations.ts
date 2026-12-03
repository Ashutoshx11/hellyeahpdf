/**
 * Kinetic type, shared by Launch Video (every headline) and Animated Typography (every line). A text block is split
 * into units (the whole block, lines, words or letters, depending on the preset); each unit gets its own window of
 * time and a state (opacity, offset, scale, blur, how much of it a wipe reveals, how far a marker has swept) drawn
 * with Canvas 2D. The maths is pure and unit tested; `drawAnimatedText` is the one place that paints it, on the page
 * (preview) and in the media worker (export) alike.
 *
 * Offsets and blur are in ems (multiples of the font size), so a preset looks the same at every size.
 */

import { clamp01, easeBy, windowProgress, type EasingId } from "./easing.ts"

export type TextPreset = "none" | "fade" | "rise" | "type-on" | "word-pop" | "mask-wipe" | "scale-blur" | "split-letters" | "highlight" | "counter"

export const TEXT_PRESETS: { id: TextPreset; label: string; hint: string }[] = [
  { id: "rise", label: "Rise", hint: "Words float up into place." },
  { id: "type-on", label: "Type on", hint: "Letters appear one by one, with a caret." },
  { id: "word-pop", label: "Word pop", hint: "Each word pops in." },
  { id: "mask-wipe", label: "Mask wipe", hint: "Each line is revealed left to right." },
  { id: "scale-blur", label: "Scale blur", hint: "Settles in from a soft blur." },
  { id: "split-letters", label: "Split letters", hint: "Letters fly in from above and below." },
  { id: "highlight", label: "Highlight", hint: "A marker sweeps behind the words." },
  { id: "counter", label: "Counter", hint: "The number in the text counts up." },
  { id: "fade", label: "Fade", hint: "A plain fade." },
  { id: "none", label: "None", hint: "No animation." },
]

export type TextAnimation = {
  preset: TextPreset
  /** Seconds from the start of the block (its scene, or its line's start) before it begins. */
  delay: number
  /** Seconds from the first unit starting to the last one settling. */
  duration: number
  easing: EasingId
}

export type UnitKind = "block" | "line" | "word" | "char"

export function presetUnit(preset: TextPreset): UnitKind {
  switch (preset) {
    case "rise": case "word-pop": return "word"
    case "type-on": case "split-letters": return "char"
    case "mask-wipe": case "highlight": return "line"
    default: return "block"
  }
}

/** Share of the duration each unit takes to arrive, for the staggered presets; the rest is the stagger. */
const UNIT_SHARE: Partial<Record<TextPreset, number>> = { rise: 0.6, "word-pop": 0.5, "split-letters": 0.4, "mask-wipe": 0.7, highlight: 0.75 }

/**
 * When unit `index` of `count` animates, in seconds from the block's start. The first starts at `delay` and the last
 * finishes at `delay + duration`, whatever the count. Type-on is a step: each letter appears at its moment.
 */
export function unitWindow(animation: TextAnimation, index: number, count: number) {
  const duration = Math.max(0, animation.duration)
  const n = Math.max(1, count)
  const i = Math.min(n - 1, Math.max(0, index))
  if (animation.preset === "type-on") return { start: animation.delay + (duration * (i + 1)) / n, length: 0 }
  if (n === 1) return { start: animation.delay, length: duration }
  const length = duration * (UNIT_SHARE[animation.preset] ?? 1)
  const stagger = (duration - length) / (n - 1)
  return { start: animation.delay + i * stagger, length }
}

export const animationEnd = (animation: TextAnimation) => Math.max(0, animation.delay) + Math.max(0, animation.duration)

export type UnitState = {
  opacity: number
  /** Ems. */
  dx: number
  dy: number
  scale: number
  /** Radians. */
  rotate: number
  /** Ems. */
  blur: number
  /** How much of the unit a wipe shows, 0–1. */
  reveal: number
  /** How far a highlight marker has swept, 0–1. */
  marker: number
  /** How far a counter has counted, 0–1. */
  count: number
}

export const SETTLED: UnitState = { opacity: 1, dx: 0, dy: 0, scale: 1, rotate: 0, blur: 0, reveal: 1, marker: 1, count: 1 }

/** A unit's look at raw progress `p` (0 before it starts, 1 once it's in place) through the preset's curve. */
export function unitState(preset: TextPreset, p: number, easing: EasingId, index = 0): UnitState {
  const t = clamp01(p)
  if (t >= 1) return SETTLED
  const e = easeBy(easing, t)
  const fast = (speed: number) => clamp01(t * speed)
  switch (preset) {
    case "none": return SETTLED
    case "fade": return { ...SETTLED, opacity: e, dy: (1 - e) * 0.15 }
    case "rise": return { ...SETTLED, opacity: fast(2.2), dy: (1 - e) * 0.7 }
    case "type-on": return { ...SETTLED, opacity: t > 0 ? 1 : 0 }
    case "word-pop": return { ...SETTLED, opacity: fast(3), scale: 0.3 + 0.7 * e, dy: (1 - e) * 0.2 }
    case "mask-wipe": return { ...SETTLED, reveal: e, dx: (e - 1) * 0.35 }
    case "scale-blur": return { ...SETTLED, opacity: e, scale: 1 + (1 - e) * 0.18, blur: (1 - e) * 0.35 }
    case "split-letters": {
      const side = index % 2 ? -1 : 1
      return { ...SETTLED, opacity: fast(2), dy: (1 - e) * 0.9 * side, rotate: (1 - e) * 0.25 * side }
    }
    case "highlight": return { ...SETTLED, opacity: clamp01(t / 0.25), marker: easeBy(easing, clamp01((t - 0.25) / 0.75)) }
    case "counter": return { ...SETTLED, opacity: fast(3), dy: (1 - e) * 0.3, count: e }
  }
}

/** Unit `index` of `count` at `time` seconds from the block's start. */
export function animatedUnit(animation: TextAnimation, index: number, count: number, time: number): UnitState {
  const window = unitWindow(animation, index, count)
  return unitState(animation.preset, windowProgress(time, window.start, window.length), animation.easing, index)
}

/** Leaving: a short fade and lift that ends at `at`. Returns 0 (still fully there) to 1 (gone). */
export const EXIT_SECONDS = 0.45
export function exitProgress(time: number, at: number, length = EXIT_SECONDS) {
  return easeBy("in-out", windowProgress(time, at - length, length))
}

/* ------------------------------------------------------------- counter */

export type CounterParts = { prefix: string; value: number; decimals: number; grouping: boolean; suffix: string }

/** The first number in the text ("$12.5k", "10,000+ teams"), with what's around it. */
export function parseCounter(text: string): CounterParts | null {
  const match = /(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?/.exec(text)
  if (!match) return null
  const whole = match[1]
  const fraction = match[2] ?? ""
  return {
    prefix: text.slice(0, match.index),
    value: Number(whole.replaceAll(",", "") + fraction),
    decimals: Math.max(0, fraction.length - 1),
    grouping: whole.includes(","),
    suffix: text.slice(match.index + match[0].length),
  }
}

function formatNumber(value: number, decimals: number, grouping: boolean) {
  const fixed = value.toFixed(decimals)
  if (!grouping) return fixed
  const [whole, fraction] = fixed.split(".")
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return fraction ? `${grouped}.${fraction}` : grouped
}

/** The text with its number counted `progress` (0–1) of the way up from zero; text without a number is unchanged. */
export function counterText(text: string, progress: number) {
  const parts = parseCounter(text)
  if (!parts) return text
  const value = progress >= 1 ? parts.value : parts.value * clamp01(progress)
  return `${parts.prefix}${formatNumber(value, parts.decimals, parts.grouping)}${parts.suffix}`
}

/* ------------------------------------------------------------- layout */

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export type TextStyle = {
  /** A CSS font-family list. */
  family: string
  /** Pixels. */
  size: number
  weight: number
  color: string | CanvasGradient
  /** Line height as a multiple of the size. */
  lineHeight: number
  align: "left" | "center" | "right"
  /** Wrap width in pixels. */
  maxWidth: number
  /** Ems, may be negative. */
  tracking?: number
  italic?: boolean
  /** The marker and caret colour. */
  accent: string
}

export type LaidUnit = { text: string; x: number; width: number }
export type LaidLine = { text: string; x: number; width: number; baseline: number; words: LaidUnit[]; chars: LaidUnit[] }
export type TextLayout = { lines: LaidLine[]; width: number; height: number }

export const fontString = (style: Pick<TextStyle, "family" | "size" | "weight" | "italic">) => `${style.italic ? "italic " : ""}${style.weight} ${Math.max(1, style.size).toFixed(2)}px ${style.family}`

function applyFont(ctx: Ctx, style: TextStyle) {
  ctx.font = fontString(style)
  const spacing = `${((style.tracking ?? 0) * style.size).toFixed(2)}px`
  if ("letterSpacing" in ctx && ctx.letterSpacing !== spacing) ctx.letterSpacing = spacing
}

/** Greedy word wrap; explicit line breaks are kept and an over-long word gets a line of its own. */
export function wrapLines(text: string, maxWidth: number, measure: (text: string) => number) {
  const lines: string[] = []
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean)
    if (!words.length) { lines.push(""); continue }
    let line = words[0]
    for (const word of words.slice(1)) {
      const next = `${line} ${word}`
      if (measure(next) <= maxWidth) line = next
      else { lines.push(line); line = word }
    }
    lines.push(line)
  }
  return lines
}

const layouts = new Map<string, TextLayout>()

/** Lines, words and letters with their x positions (relative to the block's left edge) and baselines (from its top). */
export function layoutText(ctx: Ctx, text: string, style: TextStyle): TextLayout {
  const key = `${fontString(style)}|${style.tracking ?? 0}|${style.lineHeight}|${style.align}|${Math.round(style.maxWidth)}|${text}`
  const cached = layouts.get(key)
  if (cached) return cached
  applyFont(ctx, style)
  const measure = (value: string) => ctx.measureText(value).width
  const lineHeight = style.size * style.lineHeight
  const wrapped = wrapLines(text, style.maxWidth, measure)
  const widths = wrapped.map(measure)
  const width = Math.min(style.maxWidth, Math.max(0, ...widths))
  const lines = wrapped.map((line, index): LaidLine => {
    const lineWidth = widths[index]
    const x = style.align === "center" ? (width - lineWidth) / 2 : style.align === "right" ? width - lineWidth : 0
    const chars: LaidUnit[] = []
    let offset = 0
    for (const char of Array.from(line)) {
      const advance = measure(line.slice(0, offset + char.length)) - measure(line.slice(0, offset))
      chars.push({ text: char, x: x + measure(line.slice(0, offset)), width: advance })
      offset += char.length
    }
    const words: LaidUnit[] = []
    const pattern = /\S+/g
    for (let match = pattern.exec(line); match; match = pattern.exec(line)) {
      words.push({ text: match[0], x: x + measure(line.slice(0, match.index)), width: measure(match[0]) })
    }
    // Half the leading above, then roughly the cap height of a UI font.
    const baseline = index * lineHeight + (lineHeight - style.size) / 2 + style.size * 0.8
    return { text: line, x, width: lineWidth, baseline, words, chars }
  })
  const layout = { lines, width, height: lines.length * lineHeight }
  if (layouts.size > 400) layouts.clear()
  layouts.set(key, layout)
  return layout
}

/* ------------------------------------------------------------- drawing */

function drawUnit(ctx: Ctx, unit: LaidUnit, baseline: number, state: UnitState, size: number) {
  if (state.opacity <= 0.001) return
  ctx.save()
  ctx.globalAlpha *= Math.min(1, state.opacity)
  const cx = unit.x + unit.width / 2
  const cy = baseline - size * 0.32
  ctx.translate(cx + state.dx * size, cy + state.dy * size)
  if (state.rotate) ctx.rotate(state.rotate)
  if (state.scale !== 1) ctx.scale(state.scale, state.scale)
  if (state.blur > 0.002) ctx.filter = `blur(${(state.blur * size).toFixed(2)}px)`
  ctx.fillText(unit.text, -unit.width / 2, size * 0.32)
  ctx.restore()
}

export type DrawTextOptions = {
  /** Seconds from the block's start. */
  time: number
  animation: TextAnimation
  /** Seconds from the block's start at which it has fully left (Animated Typography lines with an end). */
  exitAt?: number
}

/**
 * Draws `text` with its animation at `time`, with the block's top-left corner at (x, y). Returns the layout, so
 * callers can stack blocks. `x` is the left edge of a box `style.maxWidth` wide; alignment is within that box.
 */
export function drawAnimatedText(ctx: Ctx, text: string, style: TextStyle, x: number, y: number, options: DrawTextOptions): TextLayout {
  const { animation, time } = options
  const isCounter = animation.preset === "counter"
  const layout = layoutText(ctx, text, style)
  const leave = options.exitAt === undefined ? 0 : exitProgress(time, options.exitAt)
  if (leave >= 1) return layout
  const unit = presetUnit(animation.preset)
  const left = x + (style.align === "center" ? (style.maxWidth - layout.width) / 2 : style.align === "right" ? style.maxWidth - layout.width : 0)
  const size = style.size

  ctx.save()
  applyFont(ctx, style)
  ctx.textBaseline = "alphabetic"
  ctx.textAlign = "left"
  ctx.fillStyle = style.color
  ctx.translate(left, y - leave * 0.35 * size)
  ctx.globalAlpha *= 1 - leave

  if (unit === "block") {
    const state = animatedUnit(animation, 0, 1, time)
    if (state.opacity > 0.001) {
      ctx.save()
      ctx.globalAlpha *= state.opacity
      const centerX = layout.width / 2
      const centerY = layout.height / 2
      ctx.translate(centerX + state.dx * size, centerY + state.dy * size)
      if (state.scale !== 1) ctx.scale(state.scale, state.scale)
      ctx.translate(-centerX, -centerY)
      if (state.blur > 0.002) ctx.filter = `blur(${(state.blur * size).toFixed(2)}px)`
      for (const line of layout.lines) {
        const shown = isCounter ? counterText(line.text, state.count) : line.text
        if (!isCounter) { ctx.fillText(shown, line.x, line.baseline); continue }
        // Counting digits change width; keep the line anchored the way it's aligned.
        const width = ctx.measureText(shown).width
        const at = style.align === "center" ? line.x + (line.width - width) / 2 : style.align === "right" ? line.x + line.width - width : line.x
        ctx.fillText(shown, at, line.baseline)
      }
      ctx.restore()
    }
  } else if (unit === "line") {
    layout.lines.forEach((line, index) => {
      const state = animatedUnit(animation, index, layout.lines.length, time)
      if (state.opacity <= 0.001) return
      ctx.save()
      ctx.globalAlpha *= state.opacity
      if (animation.preset === "highlight" && state.marker > 0) {
        const pad = size * 0.14
        ctx.save()
        ctx.fillStyle = style.accent
        ctx.globalAlpha *= 0.42
        ctx.beginPath()
        ctx.roundRect(line.x - pad, line.baseline - size * 0.74, (line.width + pad * 2) * state.marker, size * 0.96, size * 0.12)
        ctx.fill()
        ctx.restore()
      }
      if (state.reveal < 1) {
        ctx.beginPath()
        ctx.rect(line.x - size * 0.2, line.baseline - size * 1.1, (line.width + size * 0.4) * state.reveal, size * 1.5)
        ctx.clip()
      }
      ctx.fillText(line.text, line.x + state.dx * size, line.baseline)
      ctx.restore()
    })
  } else {
    const units = layout.lines.flatMap((line) => (unit === "word" ? line.words : line.chars).map((item) => ({ item, line })))
    units.forEach(({ item, line }, index) => {
      if (!item.text.trim()) return
      drawUnit(ctx, item, line.baseline, animatedUnit(animation, index, units.length, time), size)
    })
    // The caret, while letters are still arriving.
    if (animation.preset === "type-on" && time >= animation.delay && time < animationEnd(animation) + 0.5) {
      const shown = units.filter((_, index) => animatedUnit(animation, index, units.length, time).opacity > 0)
      const last = shown.at(-1)
      const line = last?.line ?? layout.lines[0]
      const caretX = last ? last.item.x + last.item.width : line ? line.x : 0
      const blinkOff = time > animationEnd(animation) && Math.floor(time * 4) % 2 === 1
      if (line && !blinkOff) {
        ctx.fillStyle = style.accent
        ctx.fillRect(caretX + size * 0.06, line.baseline - size * 0.78, Math.max(2, size * 0.06), size * 0.94)
      }
    }
  }
  ctx.restore()
  return layout
}
