"use client"

import * as React from "react"
import { ArrowUpRight, Code2, Eye, EyeOff, Highlighter, Image as ImageIcon, Lock, LockOpen, Paintbrush, ScanLine, Square, Type } from "lucide-react"

import { loadWallpaper, wallpaper } from "@/lib/graphics/wallpapers"
import { cn } from "@/lib/utils"

import { addShot, createDesign, updateLayer, type DesignDocument, type LayerType } from "../model/document"
import { applyTemplate, TEMPLATES, type Template } from "../model/templates"
import type { DesignEditor } from "../hooks/use-design-editor"
import { CODE_FAMILY } from "../lib/fonts"
import { fallbackColours } from "../lib/highlight"
import { makeCanvas, plainCode, renderDesign, type Picture, type Resources } from "../lib/render"
import { Hint, Tabs, iconButton } from "./ui"

export type SideTab = "templates" | "layers"

const LAYER_ICON: Record<LayerType, React.ComponentType<{ className?: string }>> = { text: Type, image: ImageIcon, shape: Square, highlight: Highlighter, redact: ScanLine, arrow: ArrowUpRight }

/** A light, generic app screen standing in for screenshots in template previews. */
let placeholder: Picture | null = null
function placeholderPicture(): Picture {
  if (placeholder) return placeholder
  const canvas = makeCanvas(1600, 1000)
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
  ctx.fillStyle = "#f8fafc"
  ctx.fillRect(0, 0, 1600, 1000)
  ctx.fillStyle = "#eef2f7"
  ctx.fillRect(0, 0, 300, 1000)
  ctx.fillStyle = "#cbd5e1"
  for (let row = 0; row < 7; row++) ctx.fillRect(48, 80 + row * 64, 160 - (row % 3) * 30, 18)
  ctx.fillStyle = "#1e293b"
  ctx.fillRect(380, 90, 520, 44)
  ctx.fillStyle = "#94a3b8"
  ctx.fillRect(380, 160, 760, 18)
  ctx.fillRect(380, 196, 640, 18)
  const tones = ["#c7d2fe", "#bae6fd", "#fbcfe8"]
  tones.forEach((tone, index) => { ctx.fillStyle = tone; ctx.fillRect(380 + index * 390, 270, 350, 260) })
  ctx.fillStyle = "#e2e8f0"
  for (let row = 0; row < 5; row++) ctx.fillRect(380, 590 + row * 70, 1130, 40)
  placeholder = canvas as Picture
  return placeholder
}

/** The design a template would make, with stand-in screenshots when the design has fewer than it shows. */
function previewOf(doc: DesignDocument, template: Template) {
  let base = doc
  const wanted = template.hero === "shots" ? Math.max(1, template.shots ?? 1) : 0
  if (doc.shots.length < wanted) {
    base = createDesign()
    for (let index = 0; index < wanted; index++) base = addShot(base, `placeholder-${index}`, { name: "", type: "image/png", width: 1600, height: 1000 })
    base = { ...base, code: doc.code }
  }
  return applyTemplate(base, template)
}

function TemplateCard({ doc, template, resources, onApply }: { doc: DesignDocument; template: Template; resources: Resources; onApply: () => void }) {
  const ref = React.useRef<HTMLCanvasElement>(null)
  const made = React.useMemo(() => previewOf(doc, template), [doc, template])
  React.useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    // Previews draw after the editor has settled, a few at a time.
    let live = true
    const timer = window.setTimeout(async () => {
      const paper = made.background.kind === "wallpaper" ? await loadWallpaper(wallpaper(made.background.id)).catch(() => null) : null
      if (!live) return
      const scale = Math.min(320 / made.width, 220 / made.height)
      canvas.width = Math.max(1, Math.round(made.width * scale))
      canvas.height = Math.max(1, Math.round(made.height * scale))
      // A code template shows the design's code, plain until the editor has highlighted it.
      const code = resources.code ?? (made.hero === "code" ? plainCode(made, fallbackColours(made.code.theme), made.code.fontSize * 0.6, CODE_FAMILY) : null)
      const images = new Map(resources.images)
      for (const shot of made.shots) if (!images.has(shot.assetId)) images.set(shot.assetId, placeholderPicture())
      renderDesign(canvas, made, { ...resources, images, wallpaper: paper, code }, { scale })
    }, 120)
    return () => { live = false; window.clearTimeout(timer) }
  }, [made, resources])
  const ratio = made.width / made.height
  return (
    <li>
      <button type="button" onClick={onApply} className="group flex w-full min-w-0 flex-col gap-1.5 rounded-lg p-1 text-left outline-none transition-colors hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring" data-template={template.id} title={`${template.label} · ${template.hint}`}>
        <span className="flex aspect-[16/11] w-full items-center justify-center overflow-hidden rounded-md bg-foreground/[0.04]">
          <canvas ref={ref} className="max-h-full max-w-full rounded-[3px] shadow-[0_0_0_1px_rgb(0_0_0/0.08)]" style={{ aspectRatio: String(ratio), height: ratio < 16 / 11 ? "100%" : "auto", width: ratio < 16 / 11 ? "auto" : "100%" }} aria-hidden="true" />
        </span>
        <span className="min-w-0 px-0.5">
          <span className="line-clamp-2 block text-[12px] leading-4 font-medium">{template.label}</span>
          <span className="block truncate text-[11px] text-muted-foreground tabular-nums">{made.width} × {made.height}</span>
        </span>
      </button>
    </li>
  )
}

/** The left-hand panel: templates (live previews with your screenshots) and the layers, top first. */
export function SidePanel({ editor, doc, tab, onTab, onTemplate }: { editor: DesignEditor; doc: DesignDocument; tab: SideTab; onTab: (tab: SideTab) => void; onTemplate: (template: Template) => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Tabs label="Templates and layers" idBase="design-side" value={tab} tabs={[{ value: "templates", label: "Templates" }, { value: "layers", label: `Layers${doc.layers.length ? ` · ${doc.layers.length}` : ""}` }]} onChange={onTab} />
      <div id="design-side-panel" role="tabpanel" aria-labelledby={`design-side-tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto">
        {tab === "templates" ? (
          <ul className="grid grid-cols-2 gap-1 p-2 @4xl:grid-cols-1 @6xl:grid-cols-2" data-testid="templates">
            {TEMPLATES.map((template) => <TemplateCard key={template.id} doc={doc} template={template} resources={editor.resources} onApply={() => onTemplate(template)} />)}
          </ul>
        ) : (
          <LayersList editor={editor} doc={doc} />
        )}
      </div>
    </div>
  )
}

function LayersList({ editor, doc }: { editor: DesignEditor; doc: DesignDocument }) {
  const { selection, select, commit } = editor
  const row = "flex h-11 min-w-0 items-center gap-2 rounded-lg px-2 text-left text-[12px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8"
  const heroLabel = doc.hero === "code" ? "Code card" : doc.hero === "shots" ? (doc.shots.length > 1 ? `${doc.shots.length} screenshots` : "Screenshot") : null
  return (
    <div className="p-2">
      <ul className="space-y-0.5" aria-label="Layers, top first" data-testid="layers">
        {[...doc.layers].reverse().map((layer) => {
          const Icon = LAYER_ICON[layer.type]
          const active = selection === layer.id
          const label = layer.type === "text" ? layer.text.split("\n")[0] || "Text" : layer.name
          return (
            <li key={layer.id} className={cn("group flex min-w-0 items-center rounded-lg", active ? "bg-foreground/[0.08]" : "hover:bg-foreground/[0.04]")}>
              <button type="button" className={cn(row, "flex-1", layer.hidden && "opacity-45")} aria-pressed={active} onClick={() => select(layer.id)} title={label}>
                <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{label}</span>
              </button>
              <button type="button" className={cn(iconButton, "@4xl:size-7")} aria-label={layer.hidden ? `Show ${label}` : `Hide ${label}`} title={layer.hidden ? "Show" : "Hide"} onClick={() => commit((current) => updateLayer(current, layer.id, { hidden: !layer.hidden }))}>
                {layer.hidden ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
              </button>
              <button type="button" className={cn(iconButton, "@4xl:size-7")} aria-label={layer.locked ? `Unlock ${label}` : `Lock ${label}`} title={layer.locked ? "Unlock" : "Lock (can’t be moved on the canvas)"} onClick={() => commit((current) => updateLayer(current, layer.id, { locked: !layer.locked }))}>
                {layer.locked ? <Lock className="size-3.5" aria-hidden="true" /> : <LockOpen className="size-3.5 opacity-50" aria-hidden="true" />}
              </button>
            </li>
          )
        })}
        {heroLabel && (
          <li className={cn("rounded-lg", selection === "hero" ? "bg-foreground/[0.08]" : "hover:bg-foreground/[0.04]")}>
            <button type="button" className={cn(row, "w-full")} aria-pressed={selection === "hero"} onClick={() => select("hero")}>
              {doc.hero === "code" ? <Code2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" /> : <ImageIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <span className="min-w-0 flex-1 truncate">{heroLabel}</span>
            </button>
          </li>
        )}
        <li>
          <button type="button" className={cn(row, "w-full text-muted-foreground hover:bg-foreground/[0.04]")} onClick={() => select(null)}>
            <Paintbrush className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">Background</span>
          </button>
        </li>
      </ul>
      {!doc.layers.length && <div className="mt-2 px-2"><Hint>Text, images, arrows, shapes, highlights and blurs you add appear here, top first.</Hint></div>}
    </div>
  )
}
