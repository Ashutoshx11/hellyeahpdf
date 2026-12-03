"use client"

import * as React from "react"
import { ArrowDown, ArrowUp, Download, LockKeyhole, Plus, Redo2, Trash2, Undo2 } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { TYPE_SIZES, type MediaAsset, type TypeLine, type TypeSize, type TypeTone, type TypographyProject } from "@/lib/motion/project"
import { cn } from "@/lib/utils"

import { useMotionEditor } from "../hooks/use-motion-editor"
import type { MotionPlayer } from "../lib/player"
import { typographyAutosave } from "../lib/storage"
import { createTypographyProject, newTypeLine, TYPE_STARTS } from "../model/templates"
import { ExportDialog } from "./export-dialog"
import { Loading, NoticeBar, SaveStatus } from "./launch-video-page"
import styles from "./product-video.module.css"
import { AspectChoice, BackgroundPanel, FontSelect, TextMotion, ThemeChoice } from "./shared-panels"
import { Stage } from "./stage"
import { LineTimeline } from "./timeline"
import { Choice, ColorRow, Section, SliderRow, SwitchRow, TextField, clock, isTyping, seconds, softButton, toolButton } from "./ui"

const createDefault = () => createTypographyProject("announcement")
const MAX_LINES = 6

export function AnimatedTypographyPage({ route }: { route: WorkspaceRoute }) {
  const editor = useMotionEditor<TypographyProject>(typographyAutosave, createDefault)
  if (!editor.doc) return <Loading label="Opening Animated Typography…" />
  return <Workspace editor={editor} doc={editor.doc} route={route} />
}

function Workspace({ editor, doc, route }: { editor: ReturnType<typeof useMotionEditor<TypographyProject>>; doc: TypographyProject; route: WorkspaceRoute }) {
  const [player, setPlayer] = React.useState<MotionPlayer | null>(null)
  const [selected, setSelected] = React.useState<string | null>(doc.lines[0]?.id ?? null)
  const [notice, setNotice] = React.useState<{ text: string; error?: boolean } | null>(null)
  const [exporting, setExporting] = React.useState(false)
  const { commit, undo, redo, library } = editor
  const onPlayer = React.useCallback((next: MotionPlayer | null) => setPlayer(next), [])
  const updateLine = (id: string, change: Partial<TypeLine>, key?: string) => commit((current) => ({ ...current, lines: current.lines.map((line) => (line.id === id ? { ...line, ...change } : line)) }), key ? `${key}-${id}` : undefined)

  async function addImage(file: File): Promise<MediaAsset | null> {
    try {
      const asset = await library.add(file, ["image"])
      commit((current) => ({ ...current, media: { ...current.media, [asset.id]: asset }, background: { ...current.background, kind: "image", imageId: asset.id } }))
      return asset
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "That picture couldn’t be added.", error: true })
      return null
    }
  }

  React.useEffect(() => {
    if (exporting) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isTyping(event.target)) return
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return }
      if (mod && event.key.toLowerCase() === "y") { event.preventDefault(); redo(); return }
      if (event.key === " " && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); player?.toggle() }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [player, undo, redo, exporting])

  const background = doc.background.imageId ? doc.media[doc.background.imageId] ?? null : null

  return (
    <div className={cn(styles.root, "@container flex h-full min-h-0 flex-col overflow-y-auto @4xl:overflow-hidden")} data-testid="animated-typography">
      <header className="flex min-h-12 shrink-0 items-center gap-3 border-b border-border py-2 pr-4 pl-4 md:pr-[196px]">
        <h1 className="shrink-0 text-sm font-semibold tracking-tight">{route.title}</h1>
        <span className="hidden min-w-0 truncate text-[11px] text-muted-foreground @md:inline" data-testid="document-summary">{doc.aspect} · {doc.lines.length} lines · {clock(doc.duration)}</span>
        <span className="ml-auto flex min-w-0 items-center gap-2">
          <SaveStatus state={editor.saveState} />
          <span className="hidden items-center gap-1 rounded-full border border-border bg-card/60 px-2 py-0.5 text-[11px] text-muted-foreground @3xl:flex"><LockKeyhole className="size-3 text-primary" aria-hidden="true" /> Stays on this device</span>
        </span>
      </header>

      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-2 py-1.5" role="toolbar" aria-label="Editor tools">
        <button type="button" className={toolButton} onClick={undo} disabled={!editor.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)" data-testid="undo"><Undo2 className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={toolButton} onClick={redo} disabled={!editor.canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)" data-testid="redo"><Redo2 className="size-3.5" aria-hidden="true" /></button>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
        <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto" role="group" aria-label="Starting points">
          <span className="hidden shrink-0 px-1.5 text-[11px] text-muted-foreground @md:inline">Start from</span>
          {TYPE_STARTS.map((start) => (
            <button key={start.id} type="button" className={toolButton} onClick={() => {
              const next = { ...createTypographyProject(start.id, doc.aspect), name: doc.name }
              commit((current) => ({ ...current, ...next, media: current.media }))
              setSelected(next.lines[0]?.id ?? null)
            }}>{start.name}</button>
          ))}
        </div>
        <div className="ml-auto flex items-center">
          <ActionButton size="sm" contentClassName="h-11 @4xl:h-8" onClick={() => { player?.pause(); setExporting(true) }} aria-haspopup="dialog" data-testid="export"><Download className="size-3.5" aria-hidden="true" /> Export</ActionButton>
        </div>
      </div>

      {notice && <NoticeBar notice={notice} onDismiss={() => setNotice(null)} />}

      <div className={cn(styles.workspace, "grid shrink-0 grid-cols-1 @4xl:min-h-0 @4xl:flex-1 @4xl:grid-cols-[minmax(0,1fr)_300px] @4xl:grid-rows-[minmax(260px,1fr)_auto] @6xl:grid-cols-[minmax(0,1fr)_336px]")} data-testid="workspace">
        <div className={cn(styles.workspacePreview, "order-1 flex min-w-0 flex-col @4xl:order-none @4xl:col-start-1 @4xl:row-start-1 @4xl:h-auto @4xl:min-h-0")}>
          <Stage doc={doc} library={library} onPlayer={onPlayer} transparent={doc.background.kind === "transparent"} />
        </div>
        <aside className={cn(styles.workspaceInspector, "order-3 min-h-0 divide-y divide-border/70 border-t border-border bg-card/40 @4xl:order-none @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1 @4xl:overflow-y-auto @4xl:border-t-0 @4xl:border-l")} aria-label="Properties">
          <Section title="Lines" action={doc.lines.length < MAX_LINES ? (
            <button type="button" className={cn(softButton, "-my-2")} data-testid="add-line" onClick={() => {
              const line = newTypeLine(Math.min(doc.duration - 1, (doc.lines.at(-1)?.start ?? 0) + 0.6))
              commit((current) => ({ ...current, lines: [...current.lines, line] }))
              setSelected(line.id)
            }}><Plus className="size-3.5" aria-hidden="true" /> Add</button>
          ) : undefined}>
            <div className="space-y-2">
              {doc.lines.map((line, index) => (
                <LineCard key={line.id} line={line} index={index} count={doc.lines.length} total={doc.duration} open={selected === line.id} onOpen={() => setSelected(line.id)}
                  update={(change, key) => updateLine(line.id, change, key)}
                  move={(by) => commit((current) => {
                    const lines = [...current.lines]
                    const [item] = lines.splice(index, 1)
                    lines.splice(Math.max(0, Math.min(lines.length, index + by)), 0, item)
                    return { ...current, lines }
                  })}
                  remove={() => commit((current) => ({ ...current, lines: current.lines.filter((item) => item.id !== line.id) }))} />
              ))}
              {!doc.lines.length && <p className="text-[12px] text-muted-foreground">No lines yet.</p>}
            </div>
          </Section>
          <Section title="Timing">
            <SliderRow label="Video length" value={doc.duration} min={1} max={30} step={0.5} format={seconds} onChange={(duration) => commit((current) => ({ ...current, duration }), "duration")} />
          </Section>
          <Section title="Style">
            <AspectChoice value={doc.aspect} onChange={(aspect) => commit((current) => ({ ...current, aspect }))} />
            <Choice<"center" | "left"> label="Alignment" value={doc.align} onChange={(align) => commit((current) => ({ ...current, align }))} options={[{ value: "center", label: "Centred" }, { value: "left", label: "Left" }]} />
            <ThemeChoice value={doc.brand.theme} onChange={(theme) => commit((current) => ({ ...current, brand: { ...current.brand, theme } }))} />
            <ColorRow label="Accent" value={doc.brand.accent} onChange={(accent) => commit((current) => ({ ...current, brand: { ...current.brand, accent } }), "accent")} />
            <SwitchRow label="Custom text colour" checked={Boolean(doc.textColor)} onChange={(on) => commit((current) => ({ ...current, textColor: on ? (current.brand.theme === "dark" ? "#ffffff" : "#111111") : "" }))} />
            {doc.textColor && <ColorRow label="Text colour" value={doc.textColor} onChange={(textColor) => commit((current) => ({ ...current, textColor }), "text-color")} swatches={["#ffffff", "#f5f5f4", "#111111", "#0b1220", "#fde68a", "#bae6fd"]} />}
            <FontSelect value={doc.brand.font} onChange={(font) => commit((current) => ({ ...current, brand: { ...current.brand, font } }))} />
          </Section>
          <Section title="Background">
            <BackgroundPanel value={doc.background} allowTransparent image={background}
              onChange={(value, key) => commit((current) => ({ ...current, background: value }), key)} onPickImage={(file) => void addImage(file)} />
            {doc.background.kind === "transparent" && <p className="text-[11px] leading-4 text-muted-foreground">The preview shows a checkerboard. Export “Transparent” for a WebM with an alpha channel, if this browser supports it.</p>}
          </Section>
        </aside>
        <div className={cn(styles.workspaceTimeline, "order-2 min-w-0 @4xl:order-none @4xl:col-start-1 @4xl:row-start-2")}>
          <LineTimeline doc={doc} player={player} selected={selected} onSelect={setSelected} onMove={(id, start) => {
            const line = doc.lines.find((item) => item.id === id)
            const shift = line ? start - line.start : 0
            updateLine(id, { start, end: line?.end === null || !line ? null : Math.min(doc.duration, line.end + shift) }, "start")
          }} />
        </div>
      </div>

      {exporting && <ExportDialog doc={doc} library={library} onClose={() => setExporting(false)} />}
    </div>
  )
}

const WEIGHTS = [{ value: 400, label: "Regular" }, { value: 600, label: "Semi" }, { value: 700, label: "Bold" }, { value: 850, label: "Black" }]

function LineCard({ line, index, count, total, open, onOpen, update, move, remove }: {
  line: TypeLine
  index: number
  count: number
  total: number
  open: boolean
  onOpen: () => void
  update: (change: Partial<TypeLine>, key?: string) => void
  move: (by: number) => void
  remove: () => void
}) {
  return (
    <div className={cn("rounded-xl border p-2.5 transition-colors", open ? "border-foreground/25 bg-foreground/[0.03]" : "border-border")} data-testid="line-card">
      <div className="flex items-center gap-1">
        <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:min-h-7" aria-expanded={open} onClick={onOpen}>
          <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-foreground/[0.07] text-[10px] font-semibold tabular-nums">{index + 1}</span>
          <span className="min-w-0 truncate text-[12px] font-medium">{line.text || "Empty line"}</span>
        </button>
        <button type="button" className={cn(toolButton, "-my-1")} aria-label={`Move line ${index + 1} up`} disabled={index === 0} onClick={() => move(-1)}><ArrowUp className="size-3" aria-hidden="true" /></button>
        <button type="button" className={cn(toolButton, "-my-1")} aria-label={`Move line ${index + 1} down`} disabled={index === count - 1} onClick={() => move(1)}><ArrowDown className="size-3" aria-hidden="true" /></button>
        <button type="button" className={cn(toolButton, "-my-1")} aria-label={`Delete line ${index + 1}`} onClick={remove}><Trash2 className="size-3" aria-hidden="true" /></button>
      </div>
      {open && (
        <div className="mt-2 space-y-3">
          <TextField label="Text" value={line.text} maxLength={160} onChange={(text) => update({ text }, "text")} testId={`line-text-${index}`} />
          <TextMotion preset={line.animation.preset} duration={line.animation.duration} easing={line.animation.easing}
            onPreset={(preset) => update({ animation: { ...line.animation, preset } })}
            onDuration={(duration) => update({ animation: { ...line.animation, duration } }, "anim-duration")}
            onEasing={(easing) => update({ animation: { ...line.animation, easing } })} />
          <SliderRow label="Starts at" value={line.start} min={0} max={Math.max(0.5, total - 0.5)} step={0.1} format={seconds} onChange={(start) => update({ start }, "start")} />
          <SwitchRow label="Leaves before the end" checked={line.end !== null} onChange={(on) => update({ end: on ? Math.min(total, line.start + 2.5) : null })} />
          {line.end !== null && <SliderRow label="Leaves at" value={line.end} min={Math.min(total, line.start + 0.5)} max={total} step={0.1} format={seconds} onChange={(end) => update({ end }, "end")} />}
          <Choice<TypeSize> label="Size" value={line.size} onChange={(size) => update({ size })} options={(Object.keys(TYPE_SIZES) as TypeSize[]).reverse().map((size) => ({ value: size, label: TYPE_SIZES[size].label }))} />
          <Choice<number> label="Weight" value={line.weight} onChange={(weight) => update({ weight })} options={WEIGHTS} />
          <Choice<TypeTone> label="Colour" value={line.tone} onChange={(tone) => update({ tone })} options={[{ value: "text", label: "Text" }, { value: "accent", label: "Accent" }, { value: "muted", label: "Soft" }]} />
        </div>
      )}
    </div>
  )
}
