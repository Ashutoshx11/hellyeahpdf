"use client"

import * as React from "react"
import { PiArrowCounterClockwise, PiArrowUUpLeft, PiCaretDown, PiCaretUp, PiCheck, PiCopy, PiDownloadSimple, PiMagnifyingGlass } from "react-icons/pi"

import { applyTextTool, findMatches, pageOffsets, replaceAll, replaceMatch, TEXT_TOOLS, textStats, type Range, type TextTool } from "../lib/text-tools"

type Props = {
  text: string
  edited: boolean
  onChange: (text: string) => void
  onReset: () => void
  onDownload: (text: string) => void
}

// The mirror behind the textarea must wrap exactly like it: same font, padding, border and scrollbar gutter.
const BOX = "absolute inset-0 m-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-2xl border border-transparent px-4 py-3 font-mono text-[12px]/[20px] [scrollbar-gutter:stable] [tab-size:4]"

/** The recognised text, editable, with search and replace and a few clean-ups. */
export function OcrTextPanel({ text, edited, onChange, onReset, onDownload }: Props) {
  const [query, setQuery] = React.useState("")
  const [replacement, setReplacement] = React.useState("")
  const [matchCase, setMatchCase] = React.useState(false)
  const [current, setCurrent] = React.useState(0)
  const [copied, setCopied] = React.useState(false)
  const [history, setHistory] = React.useState<string[]>([])
  const areaRef = React.useRef<HTMLTextAreaElement>(null)
  const mirrorRef = React.useRef<HTMLDivElement>(null)
  const searchRef = React.useRef<HTMLInputElement>(null)

  const matches = React.useMemo(() => findMatches(text, query, matchCase), [text, query, matchCase])
  const pages = React.useMemo(() => pageOffsets(text), [text])
  const stats = React.useMemo(() => textStats(text), [text])
  const active = matches.length ? Math.min(current, matches.length - 1) : -1

  React.useEffect(() => { if (!copied) return; const timer = window.setTimeout(() => setCopied(false), 1600); return () => window.clearTimeout(timer) }, [copied])
  // Keeps the highlights under the text after edits that change the height.
  React.useLayoutEffect(() => { if (mirrorRef.current && areaRef.current) mirrorRef.current.scrollTop = areaRef.current.scrollTop })

  /** Scrolls the text so the mirror element matching `selector` sits a third of the way down. */
  function reveal(selector: string) {
    const target = mirrorRef.current?.querySelector<HTMLElement>(selector)
    const area = areaRef.current
    if (!target || !area) return
    area.scrollTop = Math.max(0, target.offsetTop - area.clientHeight / 3)
    mirrorRef.current!.scrollTop = area.scrollTop
  }

  function go(index: number) {
    if (!matches.length) return
    const next = (index + matches.length) % matches.length
    setCurrent(next)
    const [start, end] = matches[next]
    areaRef.current?.setSelectionRange(start, end)
    requestAnimationFrame(() => reveal(`[data-match="${next}"]`))
  }

  function commit(next: string) {
    if (next === text) return
    setHistory((past) => [...past.slice(-49), text])
    onChange(next)
  }

  function undo() {
    const previous = history.at(-1)
    if (previous === undefined) return
    setHistory((past) => past.slice(0, -1))
    onChange(previous)
  }

  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied(true) } catch {
      // Clipboard access can be refused; select everything so Ctrl+C still works.
      areaRef.current?.focus()
      areaRef.current?.select()
    }
  }

  const replaceOne = () => {
    if (active < 0) return
    const next = replaceMatch(text, query, replacement, matchCase, active)
    commit(next.text)
    setCurrent(next.current)
  }

  return (
    <section
      className="mt-5 rounded-2xl border border-border bg-card p-4 shadow-sm"
      aria-labelledby="ocr-text-heading"
      onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") { event.preventDefault(); searchRef.current?.focus(); searchRef.current?.select() } }}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id="ocr-text-heading" className="text-[13px]/[18px] font-medium">Recognised text</h2>
        <span className="text-[11px] text-muted-foreground" aria-live="polite">{stats.words.toLocaleString()} words · {stats.characters.toLocaleString()} characters · {stats.lines.toLocaleString()} lines{edited ? " · edited" : ""}</span>
        <div className="ml-auto flex flex-wrap gap-1.5">
          <PanelButton onClick={() => void copy()} label="Copy full text">{copied ? <PiCheck className="size-3.5 text-primary" aria-hidden="true" /> : <PiCopy className="size-3.5" aria-hidden="true" />}{copied ? "Copied" : "Copy full text"}</PanelButton>
          <PanelButton onClick={() => onDownload(text)} label="Download text as shown (.txt)"><PiDownloadSimple className="size-3.5" aria-hidden="true" /> Download .txt</PanelButton>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <label className="relative flex min-w-[180px] flex-1 items-center">
          <PiMagnifyingGlass className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setCurrent(0) }}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); go(event.shiftKey ? active - 1 : active + 1) } }}
            placeholder="Search the text"
            aria-label="Search the recognised text"
            className="h-8 w-full rounded-lg border border-border bg-background/40 pr-2 pl-8 text-[12px] outline-none focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary/20"
          />
        </label>
        <span className="min-w-16 text-center text-[11px] text-muted-foreground tabular-nums" role="status" aria-label="Search matches">{query ? matches.length ? `${active + 1} of ${matches.length}` : "No matches" : ""}</span>
        <IconButton label="Previous match" disabled={!matches.length} onClick={() => go(active - 1)}><PiCaretUp className="size-3.5" aria-hidden="true" /></IconButton>
        <IconButton label="Next match" disabled={!matches.length} onClick={() => go(active + 1)}><PiCaretDown className="size-3.5" aria-hidden="true" /></IconButton>
        <button type="button" aria-pressed={matchCase} aria-label="Match case" onClick={() => setMatchCase(!matchCase)} title="Match case" className={`h-8 rounded-lg border px-2.5 text-[11px] font-medium ${matchCase ? "border-primary/40 bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>Aa</button>
        {pages.length > 1 && (
          <select aria-label="Go to page" value="" onChange={(event) => { const page = Number(event.target.value); if (page) reveal(`[data-page="${page}"]`) }} className="h-8 rounded-lg border border-border bg-background/40 px-2 text-[11px] text-muted-foreground">
            <option value="">Go to page…</option>
            {pages.map(({ page }) => <option key={page} value={page}>Page {page}</option>)}
          </select>
        )}
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <input
          type="text"
          value={replacement}
          onChange={(event) => setReplacement(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); replaceOne() } }}
          placeholder="Replace with"
          aria-label="Replace with"
          className="h-8 min-w-[180px] flex-1 rounded-lg border border-border bg-background/40 px-2.5 text-[12px] outline-none focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary/20"
        />
        <PanelButton onClick={replaceOne} disabled={active < 0} label="Replace this match">Replace</PanelButton>
        <PanelButton onClick={() => commit(replaceAll(text, query, replacement, matchCase))} disabled={!matches.length} label="Replace every match">Replace all</PanelButton>
      </div>

      <div className="relative mt-3 h-[420px] max-h-[60vh] rounded-2xl border border-border bg-background/40">
        <div ref={mirrorRef} aria-hidden="true" className={`${BOX} overflow-hidden text-transparent`}>
          <Highlights text={text} matches={matches} active={active} pages={pages} />
        </div>
        <textarea
          ref={areaRef}
          value={text}
          onChange={(event) => onChange(event.target.value)}
          onScroll={(event) => { if (mirrorRef.current) mirrorRef.current.scrollTop = event.currentTarget.scrollTop }}
          spellCheck={false}
          aria-label="Recognised text"
          className={`${BOX} resize-none overflow-y-auto bg-transparent text-foreground outline-none focus-visible:border-primary/50`}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Clean up</span>
        {TEXT_TOOLS.map((tool) => <PanelButton key={tool.id} title={tool.hint} onClick={() => commit(applyTextTool(text, tool.id as TextTool))}>{tool.label}</PanelButton>)}
        <div className="ml-auto flex gap-1.5">
          <PanelButton onClick={undo} disabled={!history.length} label="Undo the last clean-up or replace"><PiArrowUUpLeft className="size-3.5" aria-hidden="true" /> Undo</PanelButton>
          <PanelButton onClick={() => { setHistory([]); onReset() }} disabled={!edited} label="Reset to the recognised text"><PiArrowCounterClockwise className="size-3.5" aria-hidden="true" /> Reset</PanelButton>
        </div>
      </div>
    </section>
  )
}

/** The text again, invisible, with the matches marked and an anchor at each page marker. */
function Highlights({ text, matches, active, pages }: { text: string; matches: Range[]; active: number; pages: Array<{ page: number; at: number }> }) {
  const cuts = [...new Set([0, text.length, ...matches.flat(), ...pages.map((page) => page.at)])].sort((a, b) => a - b)
  const parts: React.ReactNode[] = []
  let match = 0
  let anchor = 0
  for (let index = 0; index < cuts.length - 1; index += 1) {
    const [start, end] = [cuts[index], cuts[index + 1]]
    while (anchor < pages.length && pages[anchor].at <= start) { if (pages[anchor].at === start) parts.push(<span key={`p${anchor}`} data-page={pages[anchor].page} />); anchor += 1 }
    while (match < matches.length && matches[match][1] <= start) match += 1
    const inside = match < matches.length && matches[match][0] <= start
    const slice = text.slice(start, end)
    parts.push(inside
      ? <mark key={start} data-match={match} className={`rounded-[3px] text-transparent ${match === active ? "bg-primary/45" : "bg-amber-300/40"}`}>{slice}</mark>
      : <React.Fragment key={start}>{slice}</React.Fragment>)
  }
  // A final newline needs something after it to take up its line, as it does in the textarea.
  return <>{parts}{"​"}</>
}

function PanelButton({ children, label, title, ...props }: { children: React.ReactNode; label?: string; title?: string; onClick: () => void; disabled?: boolean }) {
  return <button type="button" aria-label={label} title={title ?? label} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[11px] font-medium hover:bg-accent disabled:pointer-events-none disabled:opacity-40" {...props}>{children}</button>
}

function IconButton({ children, label, ...props }: { children: React.ReactNode; label: string; onClick: () => void; disabled: boolean }) {
  return <button type="button" aria-label={label} title={label} className="flex size-8 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40" {...props}>{children}</button>
}
