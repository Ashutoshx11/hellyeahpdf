"use client"

import * as React from "react"
import { Film, Type } from "lucide-react"

import { PanelSection, PanelTabs } from "@/components/studio-editor/kit"

import type { Asset, TextClip, VideoProject } from "../model/document"
import type { MediaStore } from "../lib/media-store"
import { MediaBin } from "./media-bin"
import { Hint } from "./ui"

/** A title look: the text clip's own settings, sized for a 1080-line frame (scaled to the project's height). */
export type TitleStyle = { id: string; name: string; text: string; style: Partial<Pick<TextClip, "font" | "bold" | "size" | "color" | "box" | "boxOpacity">>; y?: number }

export const TITLE_STYLES: TitleStyle[] = [
  { id: "title", name: "Title", text: "Title", style: {} },
  { id: "clean", name: "Clean", text: "Title", style: { box: null } },
  { id: "lower-third", name: "Lower third", text: "Name · Role", style: { size: 56, boxOpacity: 0.6 }, y: 0.32 },
  { id: "caption", name: "Caption", text: "Caption", style: { size: 44, bold: false, boxOpacity: 0.7 }, y: 0.4 },
  { id: "serif", name: "Serif", text: "Chapter one", style: { font: "serif", bold: false, size: 88, box: null } },
  { id: "mono", name: "Mono", text: "> hello", style: { font: "mono", bold: false, size: 64, box: null } },
]

const FONT = { sans: "ui-sans-serif, system-ui, sans-serif", serif: "ui-serif, Georgia, serif", mono: "ui-monospace, monospace" }

/** A small picture of a title look on a dark frame. */
function TitleSwatch({ preset }: { preset: TitleStyle }) {
  const style = { font: "sans" as const, bold: true, size: 96, color: "#ffffff", box: "#000000" as string | null, boxOpacity: 0.5, ...preset.style }
  return (
    <span className="relative flex size-full items-center justify-center bg-[linear-gradient(135deg,#3b4a5a,#1d242c)]">
      <span className="absolute left-1/2 max-w-[90%] -translate-x-1/2 -translate-y-1/2 truncate rounded-[3px] px-1.5 py-0.5 leading-tight"
        style={{
          top: `${50 + (preset.y ?? 0) * 100}%`,
          fontFamily: FONT[style.font],
          fontWeight: style.bold ? 700 : 400,
          fontSize: Math.max(8, Math.round(style.size / 6)),
          color: style.color,
          background: style.box ? `color-mix(in srgb, ${style.box} ${Math.round(style.boxOpacity * 100)}%, transparent)` : undefined,
        }}>
        {preset.text}
      </span>
    </span>
  )
}

type Tab = "media" | "titles"
const TABS = [
  { value: "media", label: "Media", icon: Film },
  { value: "titles", label: "Titles", icon: Type },
] as const

/** The left panel: the project's media, and title looks to add at the playhead. */
export function LibraryPanel({ doc, media, importing, onImport, onAdd, onRemove, onAddTitle }: {
  doc: VideoProject
  media: MediaStore
  importing: boolean
  onImport: (files: File[]) => void
  onAdd: (asset: Asset) => void
  onRemove: (asset: Asset) => void
  onAddTitle: (style: TitleStyle) => void
}) {
  const [tab, setTab] = React.useState<Tab>("media")
  const panelId = "ve-library-panel"
  return (
    <aside aria-label="Media bin" className="flex h-full min-h-0 flex-col bg-card/30">
      <div className="shrink-0 border-b border-border p-3">
        <PanelTabs label="Library" idBase="ve-library" panelId={panelId} value={tab} tabs={TABS} onChange={setTab} />
      </div>
      <div id={panelId} role="tabpanel" aria-labelledby={`ve-library-tab-${tab}`} className="flex min-h-0 flex-1 flex-col @4xl:overflow-y-auto @4xl:overscroll-contain">
        {tab === "media" ? (
          <MediaBin doc={doc} media={media} importing={importing} onImport={onImport} onAdd={onAdd} onRemove={onRemove} />
        ) : (
          <PanelSection id="ve-title-looks" title="Titles">
            {/* Tiles like the kit's presets, but each one is an action (add this look), not a choice to keep. */}
            <ul className="grid grid-cols-2 gap-2" aria-label="Title looks">
              {TITLE_STYLES.map((preset) => (
                <li key={preset.id}>
                  <button type="button" onClick={() => onAddTitle(preset)} title={`Add a “${preset.name}” title at the playhead`} aria-label={`Add ${preset.name} title`} data-testid={`title-look-${preset.id}`}
                    className="group flex w-full min-w-0 flex-col items-center gap-1.5 rounded-xl p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="relative flex aspect-[16/10] w-full overflow-hidden rounded-xl border border-border transition-[border-color,transform] group-hover:border-foreground/25 group-active:scale-[0.97]" aria-hidden="true">
                      <TitleSwatch preset={preset} />
                    </span>
                    <span className="w-full truncate text-center text-[11px] leading-4 text-muted-foreground group-hover:text-foreground" aria-hidden="true">{preset.name}</span>
                  </button>
                </li>
              ))}
            </ul>
            <Hint>Adds a title at the playhead on the top video track. Edit its text and look on the right; T adds a plain one.</Hint>
          </PanelSection>
        )}
      </div>
    </aside>
  )
}
