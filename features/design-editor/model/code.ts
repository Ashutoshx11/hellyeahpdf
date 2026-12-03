/**
 * Code cards: the languages and themes offered, and the card's layout. Highlighting itself is Shiki (MIT), loaded only
 * when a code card is first shown (lib/highlight.ts); its themes are MIT-licensed VS Code themes bundled by Shiki.
 * Plain data and maths, so it runs in Node tests.
 */

import type { CodeCard, CodeLanguage } from "./document.ts"

export const LANGUAGES: { id: CodeLanguage; label: string }[] = [
  { id: "typescript", label: "TypeScript" }, { id: "tsx", label: "TSX" }, { id: "javascript", label: "JavaScript" }, { id: "python", label: "Python" },
  { id: "rust", label: "Rust" }, { id: "go", label: "Go" }, { id: "bash", label: "Shell" }, { id: "json", label: "JSON" }, { id: "css", label: "CSS" },
  { id: "html", label: "HTML" }, { id: "sql", label: "SQL" }, { id: "java", label: "Java" }, { id: "swift", label: "Swift" }, { id: "kotlin", label: "Kotlin" },
  { id: "ruby", label: "Ruby" }, { id: "php", label: "PHP" }, { id: "yaml", label: "YAML" }, { id: "markdown", label: "Markdown" }, { id: "c", label: "C" }, { id: "cpp", label: "C++" },
]

/** Our names for Shiki's themes; `shiki` is the bundled theme, `tone` whether it's light or dark. */
export const CODE_THEMES: { id: string; label: string; shiki: string; tone: "light" | "dark" }[] = [
  { id: "midnight", label: "Midnight", shiki: "github-dark-default", tone: "dark" },
  { id: "daylight", label: "Daylight", shiki: "github-light-default", tone: "light" },
  { id: "vitesse", label: "Vitesse", shiki: "vitesse-dark", tone: "dark" },
  { id: "vitesse-light", label: "Vitesse Light", shiki: "vitesse-light", tone: "light" },
  { id: "nord", label: "Nord", shiki: "nord", tone: "dark" },
  { id: "dracula", label: "Dracula", shiki: "dracula", tone: "dark" },
  { id: "one-dark", label: "One Dark", shiki: "one-dark-pro", tone: "dark" },
  { id: "mocha", label: "Mocha", shiki: "catppuccin-mocha", tone: "dark" },
  { id: "latte", label: "Latte", shiki: "catppuccin-latte", tone: "light" },
  { id: "rose-pine", label: "Rosé Pine", shiki: "rose-pine", tone: "dark" },
  { id: "dawn", label: "Rosé Pine Dawn", shiki: "rose-pine-dawn", tone: "light" },
  { id: "everforest", label: "Everforest", shiki: "everforest-dark", tone: "dark" },
]

export const codeTheme = (id: string) => CODE_THEMES.find((theme) => theme.id === id) ?? CODE_THEMES[0]
export const isCodeThemeId = (id: unknown) => CODE_THEMES.some((theme) => theme.id === id)
export const isLanguage = (id: unknown): id is CodeLanguage => LANGUAGES.some((language) => language.id === id)

/** Tabs become two spaces; trailing blank lines go. Keeps at least one line. */
export function codeLines(code: string) {
  const lines = code.replace(/\t/g, "  ").replace(/\s+$/, "").split(/\r?\n/)
  return lines.length ? lines : [""]
}

export const MAX_CODE_LINES = 80

export type CodeLayout = {
  width: number
  height: number
  padX: number
  top: number
  lineHeight: number
  gutter: number
  bar: number
  charWidth: number
}

/**
 * The card's natural size for this code at its font size: a title bar (or just padding), the lines, a line-number
 * gutter when shown. `charWidth` is the monospace advance at the font size (measured by the caller).
 */
export function codeLayout(card: Pick<CodeCard, "code" | "fontSize" | "lineNumbers" | "chrome" | "title">, charWidth: number): CodeLayout {
  const lines = codeLines(card.code).slice(0, MAX_CODE_LINES)
  const size = card.fontSize
  const padX = size * 1.5
  const bar = card.chrome === "dots" || card.title ? size * 2.4 : 0
  const top = bar ? bar + size * 0.4 : padX
  const lineHeight = Math.round(size * 1.6 * 100) / 100
  const gutter = card.lineNumbers ? (String(lines.length).length + 2) * charWidth : 0
  const longest = Math.max(...lines.map((line) => line.length), 1)
  const width = Math.max(size * 18, padX * 2 + gutter + longest * charWidth)
  const height = top + lines.length * lineHeight + padX
  return { width: Math.ceil(width), height: Math.ceil(height), padX, top, lineHeight, gutter, bar, charWidth }
}
