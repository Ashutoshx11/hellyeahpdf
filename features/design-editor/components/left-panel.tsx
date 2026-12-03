"use client"

import * as React from "react"
import { Globe, Image as ImageIcon, Layers, Palette, SlidersHorizontal, Smartphone } from "lucide-react"

import { Panel, PanelTabs } from "@/components/studio-editor/kit"

import type { DesignDocument, Shot } from "../model/document"
import type { DesignEditor } from "../hooks/use-design-editor"
import { BackgroundTab, DesignTab, LayerInspector, frameKindOf, type FrameKind } from "./inspector"
import { LayersList } from "./side-panel"

export type LeftTab = "design" | "bg" | "layers"

/**
 * The left panel: what frames the screenshot (Image · Browser · Device), then Design · BG · Layers. Code and text-only
 * designs are chosen under Design → Content; while one is showing, none of the frame modes is selected.
 */
export function LeftPanel({ editor, doc, tab, onTab, onAddShot, onReplaceShot, onBackgroundImage, onCutout }: {
  editor: DesignEditor
  doc: DesignDocument
  tab: LeftTab
  onTab: (tab: LeftTab) => void
  onAddShot: () => void
  onReplaceShot: (shotId: string) => void
  onBackgroundImage: () => void
  onCutout?: (shot: Shot) => void
}) {
  const { commit } = editor
  const kind = frameKindOf(doc.look)
  const layer = editor.selection && editor.selection !== "hero" ? doc.layers.find((item) => item.id === editor.selection) : undefined
  const setKind = (next: FrameKind) => commit((current) => {
    const frame = current.look.frame
    const kept = frameKindOf(current.look) === next
    return { ...current, hero: "shots", look: { ...current.look, frame: kept ? frame : next === "none" ? "card" : next === "browser" ? "browser-light" : "laptop" } }
  })
  return (
    <Panel label="Design settings" header={
      <>
        <PanelTabs<FrameKind> label="Frame" idBase="design-frame" value={doc.hero === "shots" ? kind : ("" as FrameKind)} onChange={setKind}
          tabs={[{ value: "none", label: "Image", icon: ImageIcon }, { value: "browser", label: "Browser", icon: Globe }, { value: "device", label: "Device", icon: Smartphone }]} />
        <PanelTabs label="Settings" idBase="design-left" panelId="design-left-panel" value={tab} onChange={onTab}
          tabs={[{ value: "design", label: "Design", icon: SlidersHorizontal }, { value: "bg", label: "BG", icon: Palette }, { value: "layers", label: doc.layers.length ? `Layers · ${doc.layers.length}` : "Layers", icon: Layers }]} />
      </>
    }>
      <div id="design-left-panel" role="tabpanel" aria-labelledby={`design-left-tab-${tab}`}>
        {tab === "design" && <DesignTab editor={editor} doc={doc} onAddShot={onAddShot} onReplaceShot={onReplaceShot} onCutout={onCutout} />}
        {tab === "bg" && <BackgroundTab doc={doc} commit={commit} onImage={onBackgroundImage} />}
        {tab === "layers" && (
          <>
            <LayersList editor={editor} doc={doc} onHero={() => onTab("design")} onBackground={() => onTab("bg")} />
            {layer ? <LayerInspector key={layer.id} editor={editor} doc={doc} layer={layer} /> : doc.layers.length > 0 && <p className="px-4 py-3 text-[11px] text-muted-foreground">Select a layer, here or on the canvas, to change it.</p>}
          </>
        )}
      </div>
    </Panel>
  )
}
