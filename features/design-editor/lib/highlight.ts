/**
 * Syntax highlighting for code cards with Shiki (MIT), loaded the first time a code card is shown: its core, the
 * JavaScript regex engine (no WebAssembly), and only the language and theme in use, each fetched once. Nothing is sent
 * anywhere; the grammars and themes are part of this site's build.
 */

import type { CodeLanguage } from "../model/document.ts"
import { codeLines, codeTheme, MAX_CODE_LINES } from "../model/code.ts"
import type { CodeToken } from "./render.ts"

type Loader = () => Promise<{ default: unknown }>

const LANGS: Record<CodeLanguage, Loader> = {
  typescript: () => import("shiki/langs/typescript.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  bash: () => import("shiki/langs/bash.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  c: () => import("shiki/langs/c.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
}

const THEMES: Record<string, Loader> = {
  "github-dark-default": () => import("shiki/themes/github-dark-default.mjs"),
  "github-light-default": () => import("shiki/themes/github-light-default.mjs"),
  "vitesse-dark": () => import("shiki/themes/vitesse-dark.mjs"),
  "vitesse-light": () => import("shiki/themes/vitesse-light.mjs"),
  nord: () => import("shiki/themes/nord.mjs"),
  dracula: () => import("shiki/themes/dracula.mjs"),
  "one-dark-pro": () => import("shiki/themes/one-dark-pro.mjs"),
  "catppuccin-mocha": () => import("shiki/themes/catppuccin-mocha.mjs"),
  "catppuccin-latte": () => import("shiki/themes/catppuccin-latte.mjs"),
  "rose-pine": () => import("shiki/themes/rose-pine.mjs"),
  "rose-pine-dawn": () => import("shiki/themes/rose-pine-dawn.mjs"),
  "everforest-dark": () => import("shiki/themes/everforest-dark.mjs"),
}

type Highlighter = {
  loadLanguage: (...langs: unknown[]) => Promise<void>
  loadTheme: (...themes: unknown[]) => Promise<void>
  getLoadedLanguages: () => string[]
  getLoadedThemes: () => string[]
  getTheme: (name: string) => { fg: string; bg: string }
  codeToTokensBase: (code: string, options: { lang: string; theme: string }) => { content: string; color?: string; fontStyle?: number }[][]
}

let highlighter: Promise<Highlighter> | null = null

function core(): Promise<Highlighter> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([import("shiki/core"), import("shiki/engine/javascript")])
    return (await createHighlighterCore({ themes: [], langs: [], engine: createJavaScriptRegexEngine() })) as unknown as Highlighter
  })()
  highlighter.catch(() => { highlighter = null })
  return highlighter
}

export type Highlighted = { lines: CodeToken[][]; foreground: string; background: string }

/** Highlights code with a theme of ours; throws if Shiki can't load (the card then shows plain text). */
export async function highlight(code: string, language: CodeLanguage, themeId: string): Promise<Highlighted> {
  const theme = codeTheme(themeId)
  const shiki = await core()
  if (!shiki.getLoadedLanguages().includes(language)) await shiki.loadLanguage((await LANGS[language]()).default)
  if (!shiki.getLoadedThemes().includes(theme.shiki)) await shiki.loadTheme((await THEMES[theme.shiki]()).default)
  const text = codeLines(code).slice(0, MAX_CODE_LINES).join("\n")
  const info = shiki.getTheme(theme.shiki)
  const tokens = shiki.codeToTokensBase(text, { lang: language, theme: theme.shiki })
  return {
    foreground: info.fg,
    background: info.bg,
    lines: tokens.map((line) => line.map((token) => ({
      content: token.content,
      color: token.color ?? info.fg,
      // Shiki's FontStyle flags: 1 italic, 2 bold.
      italic: Boolean((token.fontStyle ?? 0) & 1),
      bold: Boolean((token.fontStyle ?? 0) & 2),
    }))),
  }
}

/** The colours to show before Shiki has loaded, close to each theme's own. */
export function fallbackColours(themeId: string) {
  return codeTheme(themeId).tone === "light" ? { foreground: "#24292f", background: "#ffffff" } : { foreground: "#e6edf3", background: "#0d1117" }
}
