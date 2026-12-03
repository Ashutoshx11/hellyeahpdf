"use client"

import * as React from "react"
import { Box, Clapperboard, Move, RotateCcw, Rotate3d } from "lucide-react"

import { Panel, PanelSection, PanelTabs, PresetGrid, PresetTile, SliderField } from "@/components/studio-editor/kit"
import { wallpaper, wallpaperUrl } from "@/lib/graphics/wallpapers"
import { cn } from "@/lib/utils"

import type { DesignDocument, HeroLook } from "../model/document"
import { TILTS } from "../model/frames"
import { GRADIENTS, gradientCss } from "../model/palette"
import type { DesignEditor } from "../hooks/use-design-editor"
import { MotionPanel } from "./inspector"
import { Hint, PositionPad, softButton } from "./ui"

export type RightTab = "3d" | "motion"
type PadMode = "zoom" | "tilt"

/** The design's background as CSS, for the pad and the layout tiles, so they look like this design. */
export function backdropCss(doc: DesignDocument) {
  const bg = doc.background
  if (bg.kind === "wallpaper") {
    const paper = wallpaper(bg.id)
    const url = wallpaperUrl(paper, "thumb")
    return url ? `center / cover no-repeat url(${url}), ${paper.base}` : paper.base
  }
  if (bg.kind === "gradient") {
    const gradient = GRADIENTS.find((item) => item.id === bg.id)
    if (gradient) return gradientCss(gradient)
  }
  if (bg.kind === "solid") return bg.color
  return "linear-gradient(135deg, #d4d4d8, #a1a1aa)"
}

const FLAT = { x: 0, y: 0, z: 0 }

/** Ready-made places for the hero: one screenshot centred, rising, angled, or two and three in a row, fan or stack. */
const LAYOUTS: { id: string; label: string; patch: Partial<HeroLook>; shots?: number }[] = [
  { id: "centre", label: "Centred", patch: { offsetX: 0, offsetY: 0, scale: 100, tilt: FLAT } },
  { id: "rise", label: "Rise up", patch: { offsetX: 0, offsetY: 30, scale: 100, tilt: FLAT } },
  { id: "angled", label: "Angled", patch: { offsetX: 0, offsetY: 0, scale: 92, tilt: { x: 22, y: -22, z: 0 } } },
  { id: "lean", label: "Lean back", patch: { offsetX: 0, offsetY: 6, scale: 100, tilt: { x: 26, y: 0, z: 0 } } },
  { id: "side", label: "Side angle", patch: { offsetX: 18, offsetY: 4, scale: 86, tilt: { x: 6, y: -24, z: 0 } } },
  { id: "row", label: "Side by side", patch: { arrangement: "row", offsetX: 0, offsetY: 0, tilt: FLAT }, shots: 2 },
  { id: "fan", label: "Fan", patch: { arrangement: "fan", offsetX: 0, offsetY: 0 }, shots: 2 },
  { id: "stack", label: "Stack", patch: { arrangement: "stack", offsetX: 0, offsetY: 0 }, shots: 2 },
]

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const matches = (look: HeroLook, patch: Partial<HeroLook>) => Object.entries(patch).every(([key, value]) => same(look[key as keyof HeroLook], value))

/** A few screens on the design's backdrop, placed the way a layout preset places them. */
function LayoutPreview({ id, backdrop, tall }: { id: string; backdrop: string; tall: boolean }) {
  const screen = (style: React.CSSProperties, key?: number) => (
    <span key={key} className="absolute overflow-hidden rounded-[4px] bg-white shadow-[0_6px_14px_-4px_rgb(0_0_0/0.45)]" style={{ aspectRatio: tall ? "9 / 19" : "16 / 10", ...style }}>
      <span className="block h-[12%] bg-zinc-100" />
      <span className="m-[8%] block h-[30%] rounded-[2px] bg-zinc-200" />
    </span>
  )
  const w = tall ? 22 : 56
  const centred = { left: `${50 - w / 2}%`, width: `${w}%` }
  return (
    <span className="absolute inset-0 [perspective:320px]" style={{ background: backdrop }}>
      {id === "centre" && screen({ ...centred, top: "50%", translate: "0 -50%" })}
      {id === "rise" && screen({ ...centred, top: "42%" })}
      {id === "angled" && screen({ ...centred, top: "50%", translate: "0 -50%", transform: "rotateX(22deg) rotateY(-22deg)" })}
      {id === "lean" && screen({ ...centred, top: "50%", translate: "0 -45%", transform: "rotateX(26deg)" })}
      {id === "side" && screen({ left: `${62 - w / 2}%`, width: `${w * 0.86}%`, top: "50%", translate: "0 -50%", transform: "rotateY(-24deg) rotateX(6deg)" })}
      {id === "row" && [0, 1].map((index) => screen({ left: `${(tall ? 30 : 8) + index * (tall ? 24 : 44)}%`, width: `${tall ? 18 : 40}%`, top: "50%", translate: "0 -50%" }, index))}
      {id === "fan" && [-1, 0, 1].map((index) => screen({ left: `${50 - (tall ? 9 : 17) + index * (tall ? 20 : 24)}%`, width: `${tall ? 18 : 34}%`, top: "50%", translate: "0 -50%", rotate: `${index * 8}deg`, zIndex: index === 0 ? 2 : 1 }, index))}
      {id === "stack" && [0, 1, 2].map((index) => screen({ left: `${50 - (tall ? 9 : 20) - 8 + index * 8}%`, width: `${tall ? 18 : 40}%`, top: `${30 + index * 6}%`, zIndex: index }, index))}
    </span>
  )
}

/** The right panel: the hero's place and tilt on a 2D pad, 3D and layout presets, and motion. */
export function RightPanel({ editor, doc, tab, onTab, playing, onPlay }: {
  editor: DesignEditor
  doc: DesignDocument
  tab: RightTab
  onTab: (tab: RightTab) => void
  playing: boolean
  onPlay: (play: boolean) => void
}) {
  return (
    <Panel label="3D and motion" header={
      <PanelTabs label="3D and motion" idBase="design-right" panelId="design-right-panel" value={tab} onChange={onTab}
        tabs={[{ value: "3d", label: "3D", icon: Box }, { value: "motion", label: "Motion", icon: Clapperboard }]} />
    }>
      <div id="design-right-panel" role="tabpanel" aria-labelledby={`design-right-tab-${tab}`}>
        {tab === "3d" ? <ThreeD editor={editor} doc={doc} /> : <MotionPanel doc={doc} commit={editor.commit} playing={playing} onPlay={onPlay} />}
      </div>
    </Panel>
  )
}

function ThreeD({ editor, doc }: { editor: DesignEditor; doc: DesignDocument }) {
  const { commit } = editor
  const [mode, setMode] = React.useState<PadMode>("zoom")
  const look = doc.look
  const setLook = (patch: Partial<HeroLook>, key?: string) => commit((current) => ({ ...current, look: { ...current.look, ...patch } }), key)
  const backdrop = React.useMemo(() => backdropCss(doc), [doc])
  const empty = doc.hero === "none"
  const tall = doc.hero === "shots" && look.frame === "phone"
  const tiltId = TILTS.find((item) => same(item.tilt, look.tilt))?.id ?? null
  return (
    <>
      <div className="space-y-3 border-b border-border/60 px-4 py-3">
        <PanelTabs label="The pad sets" idBase="design-pad" size="sm" value={mode} onChange={setMode}
          tabs={[{ value: "zoom", label: "Zoom", icon: Move }, { value: "tilt", label: "Tilt", icon: Rotate3d }]} />
        {mode === "zoom" ? (
          <PositionPad label="Place" testId="position-pad" x={look.offsetX} y={look.offsetY} min={-50} max={50} step={0.5} backdrop={backdrop} disabled={empty}
            valueText={`${Math.round(look.offsetX)}% across, ${Math.round(look.offsetY)}% down`}
            onChange={(offsetX, offsetY) => setLook({ offsetX, offsetY }, "pad-place")} />
        ) : (
          <PositionPad label="Tilt" testId="tilt-pad" x={-look.tilt.y} y={-look.tilt.x} min={-60} max={60} backdrop={backdrop} disabled={empty}
            valueText={`Turned ${Math.round(look.tilt.y)}°, leaning ${Math.round(look.tilt.x)}°`}
            onChange={(x, y) => setLook({ tilt: { ...look.tilt, y: x === 0 ? 0 : -x, x: y === 0 ? 0 : -y } }, "pad-tilt")} />
        )}
        {mode === "zoom"
          ? <SliderField label="Zoom" value={look.scale} min={20} max={200} step={1} format={(value) => `${value}%`} disabled={empty} onChange={(scale) => setLook({ scale }, "scale")} />
          : <SliderField label="Rotate" value={look.tilt.z} min={-45} max={45} step={1} format={(value) => `${value}°`} disabled={empty} onChange={(z) => setLook({ tilt: { ...look.tilt, z } }, "tilt-z")} />}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground">{empty ? "Add a screenshot or a code card to place it." : "Drag the knob, or use the arrow keys."}</span>
          <button type="button" className={cn(softButton, "shrink-0 px-2.5")} disabled={empty}
            onClick={() => setLook(mode === "zoom" ? { offsetX: 0, offsetY: 0, scale: 100 } : { tilt: { ...FLAT } })}>
            <RotateCcw className="size-3.5" aria-hidden="true" /> Reset
          </button>
        </div>
      </div>

      <PanelSection id="design-3d-presets" title="3D presets">
        <PresetGrid label="3D presets">
          {TILTS.map((item) => (
            <PresetTile key={item.id} label={item.label} selected={tiltId === item.id} disabled={empty} onSelect={() => setLook({ tilt: { ...item.tilt } })}>
              <span className="absolute inset-0 flex items-center justify-center [perspective:160px]" style={{ background: backdrop }}>
                <span className="block aspect-[16/11] w-[58%] rounded-[4px] bg-white shadow-[0_6px_12px_-4px_rgb(0_0_0/0.45)]"
                  style={{ transform: `rotateX(${item.tilt.x}deg) rotateY(${-item.tilt.y}deg) rotateZ(${item.tilt.z}deg)` }}>
                  <span className="block h-[14%] rounded-t-[4px] bg-zinc-100" />
                </span>
              </span>
            </PresetTile>
          ))}
        </PresetGrid>
      </PanelSection>

      <PanelSection id="design-layouts" title="Layout presets">
        <PresetGrid label="Layout presets" columns={2}>
          {LAYOUTS.map((layout) => {
            const short = doc.hero !== "shots" ? layout.shots !== undefined : (layout.shots ?? 0) > doc.shots.length
            return (
              <PresetTile key={layout.id} label={layout.label} aspect="wide" testId={`layout-${layout.id}`} disabled={empty || short}
                title={short ? `${layout.label}: add a second screenshot first` : layout.label}
                selected={!empty && !short && matches(look, layout.patch) && (layout.shots ? true : doc.shots.length < 2)}
                onSelect={() => setLook(layout.patch)}>
                <LayoutPreview id={layout.id} backdrop={backdrop} tall={tall} />
              </PresetTile>
            )
          })}
        </PresetGrid>
        {doc.hero === "shots" && doc.shots.length < 2 && <Hint>Side by side, Fan and Stack need two or three screenshots.</Hint>}
      </PanelSection>
    </>
  )
}
