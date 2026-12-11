"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

import { highlightLine, type TokenKind } from "../model/highlight"

const TOKEN_CLASS: Record<TokenKind, string> = {
  text: "",
  command: "text-rose-700 dark:text-rose-300",
  comment: "italic text-muted-foreground",
  math: "text-sky-700 dark:text-sky-300",
  bracket: "text-amber-700 dark:text-amber-300",
}
const LINE_HEIGHT = 20
const PAD = 12
const text = "font-mono text-[12.5px] leading-5 whitespace-pre [tab-size:2]"

export type LatexEditorHandle = { goToLine: (line: number) => void }

/**
 * A plain textarea (so typing, undo, selection, IME and screen readers behave natively) over a highlighted
 * copy of the same text. Ctrl+Enter compiles. Tab indents; Esc then Tab moves focus on, as in code editors.
 */
export function LatexSourceEditor({ ref, value, onChange, onCompile, errorLines, label, describedBy }: {
  ref?: React.Ref<LatexEditorHandle>
  value: string
  onChange: (value: string) => void
  onCompile: () => void
  errorLines: readonly number[]
  label: string
  describedBy?: string
}) {
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const layerRef = React.useRef<HTMLDivElement>(null)
  const gutterRef = React.useRef<HTMLDivElement>(null)
  const tabLeaves = React.useRef(false)
  const lines = React.useMemo(() => value.split("\n"), [value])
  const highlighted = React.useMemo(() => lines.map(highlightLine), [lines])
  const errors = React.useMemo(() => new Set(errorLines), [errorLines])

  const sync = React.useCallback(() => {
    const area = textareaRef.current
    if (!area) return
    if (layerRef.current) layerRef.current.style.transform = `translate(${-area.scrollLeft}px, ${-area.scrollTop}px)`
    if (gutterRef.current) gutterRef.current.style.transform = `translateY(${-area.scrollTop}px)`
  }, [])
  React.useLayoutEffect(sync, [sync, value])

  React.useImperativeHandle(ref, () => ({
    goToLine(line: number) {
      const area = textareaRef.current
      if (!area) return
      const index = Math.min(Math.max(1, line), lines.length) - 1
      const start = lines.slice(0, index).reduce((sum, text) => sum + text.length + 1, 0)
      area.focus()
      area.setSelectionRange(start, start + lines[index].length)
      area.scrollTop = Math.max(0, index * LINE_HEIGHT - area.clientHeight / 3)
      sync()
    },
  }), [lines, sync])

  function insert(textToInsert: string) {
    const area = textareaRef.current!
    // execCommand keeps the browser's own undo history; setRangeText is the fallback.
    if (!document.execCommand?.("insertText", false, textToInsert)) {
      area.setRangeText(textToInsert, area.selectionStart, area.selectionEnd, "end")
      onChange(area.value)
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); onCompile(); return }
    if (event.key === "Escape") { tabLeaves.current = true; return }
    if (event.key === "Tab" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && !tabLeaves.current) { event.preventDefault(); insert("  ") }
    tabLeaves.current = false
  }

  return (
    <div className="relative flex h-[560px] overflow-hidden rounded-2xl border border-border bg-background/40 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30">
      <div className="relative w-12 shrink-0 overflow-hidden border-r border-border bg-muted/30 text-right text-muted-foreground/70 select-none" aria-hidden="true">
        <div ref={gutterRef} style={{ paddingTop: PAD, paddingBottom: PAD }}>
          {lines.map((_, index) => (
            <div key={index} className={cn(text, "pr-2.5 text-[11px]", errors.has(index + 1) && "font-semibold text-destructive")}>{index + 1}</div>
          ))}
        </div>
      </div>
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div ref={layerRef} className="pointer-events-none absolute top-0 left-0 min-w-full" style={{ padding: PAD }} aria-hidden="true">
          {highlighted.map((tokens, index) => (
            <div key={index} className={cn(text, "min-h-5", errors.has(index + 1) && "-mx-3 bg-destructive/10 px-3")}>
              {tokens.map((token, at) => <span key={at} className={TOKEN_CLASS[token.kind]}>{token.text}</span>)}
              {"​"}
            </div>
          ))}
        </div>
        <textarea
          ref={textareaRef}
          aria-label={label}
          aria-describedby={describedBy}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onScroll={sync}
          onKeyDown={onKeyDown}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className={cn(text, "absolute inset-0 size-full resize-none overflow-auto bg-transparent text-transparent caret-foreground outline-none selection:bg-ring/25 selection:text-transparent")}
          style={{ padding: PAD }}
        />
      </div>
    </div>
  )
}
