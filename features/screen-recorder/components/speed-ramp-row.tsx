"use client"

import type { ScreenProject, SpeedRegion } from "../model/project"
import { MAX_SPEED_RAMP } from "../model/ramps"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import { SliderRow } from "./ui"

/** How long a speed region eases into and out of its speed (0: it jumps). */
export function SpeedRampRow({ editor, doc, region }: { editor: ScreenEditor; doc: ScreenProject; region: SpeedRegion }) {
  const apply = (ramp: number, commit: boolean) => {
    const base = editor.present ?? doc
    const next = { ...base, speeds: base.speeds.map((item) => (item.id === region.id ? withRamp(item, ramp) : item)) }
    if (commit) editor.commit(next, "speed-ramp")
    else editor.preview(next)
  }
  return (
    <>
      <SliderRow label="Ramp" value={region.ramp ?? 0} min={0} max={MAX_SPEED_RAMP} step={0.05} format={(value) => (value ? `${value.toFixed(2)} s` : "Off")}
        onChange={(value) => apply(value, false)} onCommit={(value) => apply(value, true)} />
      <p className="text-[10px] leading-4 text-muted-foreground">Eases the speed in and out over this long instead of jumping. Sound keeps its pitch.</p>
    </>
  )
}

function withRamp(region: SpeedRegion, ramp: number): SpeedRegion {
  const { ramp: _old, ...rest } = region
  void _old
  return ramp > 0 ? { ...rest, ramp } : rest
}
