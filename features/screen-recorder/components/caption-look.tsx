"use client"

import type { ScreenProject } from "../model/project"
import { CAPTION_FONTS, captionLook, legacyCaptionStyle, MAX_CAPTION_LINES, type CaptionLook } from "../model/captions-style"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import { Choice, ColorRow, SliderRow, SwitchRow } from "./ui"

/** The controls for how burned-in captions look. Every change goes to `style.captions.look` and its older twin. */
export function CaptionLookControls({ editor, doc }: { editor: ScreenEditor; doc: ScreenProject }) {
  const look = captionLook(doc)
  const set = (patch: Partial<CaptionLook>, live = false) => {
    const base = editor.present ?? doc
    const next = { ...captionLook(base), ...patch }
    const value = { ...base, style: { ...base.style, captions: { ...base.style.captions, look: next, style: legacyCaptionStyle(next) } } }
    if (live) editor.preview(value)
    else editor.commit(value, "caption-look")
  }
  return (
    <div className="space-y-3" data-testid="caption-look">
      <Choice label="Position" value={look.position} onChange={(position) => set({ position })}
        options={[{ value: "bottom", label: "Bottom" }, { value: "top", label: "Top" }, { value: "custom", label: "Custom", title: "Drag the captions on the preview" }]} />
      {look.position === "custom" && <p className="text-[10px] leading-4 text-muted-foreground">Drag the Captions handle on the preview to place them.</p>}
      <Choice label="Font" value={look.font} columns={4} onChange={(font) => set({ font })} options={CAPTION_FONTS.map((font) => ({ value: font.id, label: font.name }))} />
      <SwitchRow label="Bold" checked={look.bold} onChange={(bold) => set({ bold })} />
      <SliderRow label="Size" value={Math.round(look.fontSize * 1000) / 10} min={2} max={12} step={0.5} format={(value) => `${value}%`}
        onChange={(value) => set({ fontSize: value / 100 }, true)} onCommit={(value) => set({ fontSize: value / 100 })} />
      <ColorRow label="Text colour" value={look.color} onChange={(color) => set({ color })} />
      <Choice label="Backdrop" value={look.backdrop} columns={3} onChange={(backdrop) => set({ backdrop })}
        options={[{ value: "box", label: "Box" }, { value: "outline", label: "Outline" }, { value: "none", label: "Shadow" }]} />
      {look.backdrop === "box" && (
        <>
          <ColorRow label="Box colour" value={look.boxColor} onChange={(boxColor) => set({ boxColor })} swatches={["#000000", "#ffffff", "#111827", "#1e3a8a", "#6c55ff", "#be123c"]} />
          <SliderRow label="Box opacity" value={Math.round(look.boxOpacity * 100)} min={0} max={100} step={5} format={(value) => `${value}%`}
            onChange={(value) => set({ boxOpacity: value / 100 }, true)} onCommit={(value) => set({ boxOpacity: value / 100 })} />
        </>
      )}
      <Choice label="Lines at most" value={look.maxLines} columns={3} onChange={(maxLines) => set({ maxLines })}
        options={Array.from({ length: MAX_CAPTION_LINES }, (_, index) => ({ value: index + 1, label: String(index + 1) }))} />
      <SwitchRow label="Highlight each word as it’s said" checked={look.highlight} onChange={(highlight) => set({ highlight })} />
      {look.highlight && (
        <>
          <ColorRow label="Highlight colour" value={look.highlightColor} onChange={(highlightColor) => set({ highlightColor })} swatches={["#facc15", "#22d3ee", "#4ade80", "#f472b6", "#fb923c", "#ffffff"]} />
          <p className="text-[10px] leading-4 text-muted-foreground">Word times are estimated within each phrase Whisper heard, so the highlight can run a little early or late.</p>
        </>
      )}
    </div>
  )
}
