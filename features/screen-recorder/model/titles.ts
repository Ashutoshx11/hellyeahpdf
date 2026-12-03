/**
 * Title cards: an intro, an outro or a section card between takes, with a title, a subtitle and a background (the
 * project's own background, or a solid colour), animated in and out. Timing only; render/title.ts draws them.
 */

export type TitleRole = "intro" | "section" | "outro"
export type TitleAnimation = "fade" | "rise" | "zoom" | "type" | "wipe"
export type TitleBackground = { kind: "look" } | { kind: "solid"; color: string }

export type TitleCard = {
  role: TitleRole
  title: string
  subtitle: string
  background: TitleBackground
  color: string
  align: "center" | "left"
  animation: TitleAnimation
}

export const TITLE_ANIMATIONS: { value: TitleAnimation; label: string }[] = [
  { value: "fade", label: "Fade" },
  { value: "rise", label: "Rise" },
  { value: "zoom", label: "Zoom" },
  { value: "type", label: "Type" },
  { value: "wipe", label: "Wipe" },
]

export const TITLE_ROLES: { value: TitleRole; label: string }[] = [
  { value: "intro", label: "Intro" },
  { value: "section", label: "Section" },
  { value: "outro", label: "Outro" },
]

const DEFAULT_TEXT: Record<TitleRole, { title: string; subtitle: string; duration: number }> = {
  intro: { title: "Product demo", subtitle: "A quick tour", duration: 3 },
  section: { title: "Next up", subtitle: "", duration: 2.5 },
  outro: { title: "Thanks for watching", subtitle: "Try it today", duration: 3 },
}

export function defaultTitle(role: TitleRole): { card: TitleCard; duration: number } {
  const text = DEFAULT_TEXT[role]
  return { card: { role, title: text.title, subtitle: text.subtitle, background: { kind: "look" }, color: "#ffffff", align: "center", animation: role === "section" ? "wipe" : "rise" }, duration: text.duration }
}

/** Seconds the title takes to come in, the delay before the subtitle follows, and the fade out at the end. */
export const TITLE_IN = 0.7
export const SUBTITLE_DELAY = 0.25
export const TITLE_OUT = 0.45

const easeOut = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3

/** One line's state at a moment: opacity, vertical offset (fraction of the frame height), scale, and the share revealed (typing and wipes). */
export type LineState = { opacity: number; offset: number; scale: number; reveal: number }

/** The title's and subtitle's states `local` seconds into a card `duration` seconds long. */
export function titleState(animation: TitleAnimation, local: number, duration: number): { title: LineState; subtitle: LineState } {
  const out = Math.min(1, Math.max(0, (duration - local) / TITLE_OUT))
  const line = (delay: number): LineState => {
    const t = easeOut((local - delay) / TITLE_IN)
    const base = { opacity: t * out, offset: 0, scale: 1, reveal: 1 }
    if (animation === "rise") return { ...base, offset: (1 - t) * 0.04 }
    if (animation === "zoom") return { ...base, scale: 0.86 + 0.14 * t }
    if (animation === "type") return { ...base, opacity: (local >= delay ? 1 : 0) * out, reveal: Math.min(1, Math.max(0, (local - delay) / TITLE_IN)) }
    if (animation === "wipe") return { ...base, opacity: out, reveal: t }
    return base
  }
  return { title: line(0), subtitle: line(SUBTITLE_DELAY) }
}
