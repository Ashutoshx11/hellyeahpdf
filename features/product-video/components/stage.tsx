"use client"

import * as React from "react"
import { Pause, Play, SkipBack } from "lucide-react"

import { ASPECTS, type LaunchProject, type TypographyProject } from "@/lib/motion/project"
import { cn } from "@/lib/utils"

import type { MediaLibrary } from "../lib/media-library"
import { MotionPlayer } from "../lib/player"
import styles from "./product-video.module.css"
import { clock, toolButton } from "./ui"

/** Pixels the preview is drawn at, at most: the 1080p export's long side. */
const MAX_PIXELS = 1920

export function usePlayerTime(player: MotionPlayer | null) {
  return React.useSyncExternalStore(player?.subscribe ?? noop, () => player?.time ?? 0, () => 0)
}
export function usePlaying(player: MotionPlayer | null) {
  return React.useSyncExternalStore(player?.subscribe ?? noop, () => player?.playing ?? false, () => false)
}
const noop = () => () => undefined

/** The preview, centred and fitted to the aspect ratio, with play, restart and the time under it. */
export function Stage({ doc, library, onPlayer, transparent }: {
  doc: LaunchProject | TypographyProject
  library: MediaLibrary
  onPlayer: (player: MotionPlayer | null) => void
  transparent?: boolean
}) {
  const box = React.useRef<HTMLDivElement>(null)
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const [player, setPlayer] = React.useState<MotionPlayer | null>(null)
  const [fit, setFit] = React.useState({ width: 0, height: 0 })
  const aspect = ASPECTS[doc.aspect]
  const docRef = React.useRef(doc)
  React.useLayoutEffect(() => { docRef.current = doc }, [doc])

  React.useEffect(() => {
    if (!canvas.current) return
    const created = new MotionPlayer(canvas.current, library, docRef.current)
    setPlayer(created)
    onPlayer(created)
    return () => { created.dispose(); onPlayer(null) }
  }, [library, onPlayer])

  React.useEffect(() => { player?.setDoc(doc) }, [player, doc])

  // Redraw when media finishes loading.
  const mediaVersion = React.useSyncExternalStore(library.subscribe, () => library.version, () => 0)
  React.useEffect(() => { if (player && !player.playing) player.draw() }, [player, mediaVersion])

  React.useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const measure = () => {
      const pad = element.clientWidth < 520 ? 16 : 32
      const width = Math.max(0, element.clientWidth - pad * 2)
      const height = Math.max(0, element.clientHeight - pad * 2)
      const scale = Math.min(width / aspect.width, height / aspect.height)
      setFit({ width: Math.floor(aspect.width * scale), height: Math.floor(aspect.height * scale) })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [aspect.width, aspect.height])

  React.useEffect(() => {
    const element = canvas.current
    if (!element || !fit.width) return
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const scale = Math.min(1, MAX_PIXELS / Math.max(fit.width * ratio, fit.height * ratio))
    const width = Math.max(2, Math.round(fit.width * ratio * scale))
    const height = Math.max(2, Math.round(fit.height * ratio * scale))
    if (element.width !== width || element.height !== height) {
      element.width = width
      element.height = height
      player?.draw()
    }
  }, [fit, player])

  const time = usePlayerTime(player)
  const playing = usePlaying(player)
  const duration = player?.duration ?? 0

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={box} className={cn(styles.stage, "relative flex max-h-[64svh] min-h-0 items-center justify-center overflow-hidden [aspect-ratio:var(--pv-aspect)] @4xl:max-h-none @4xl:flex-1 @4xl:[aspect-ratio:auto]")}
        style={{ "--pv-aspect": `${aspect.width} / ${aspect.height}` } as React.CSSProperties}>
        <canvas
          ref={canvas}
          data-testid="preview-canvas"
          aria-label={`Preview, ${doc.aspect}`}
          role="img"
          className={cn(styles.canvas, transparent && styles.checker, "block rounded-md")}
          style={{ width: fit.width || undefined, height: fit.height || undefined }}
          onClick={() => player?.toggle()}
        />
      </div>
      <div className="flex h-12 shrink-0 items-center gap-1 border-t border-border px-2 @4xl:h-10">
        <button type="button" className={toolButton} aria-label="Back to the start" onClick={() => player?.seek(0)}><SkipBack className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={cn(toolButton, "text-foreground")} aria-label={playing ? "Pause" : "Play"} data-testid="play" onClick={() => player?.toggle()}>
          {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
        </button>
        <span className="ml-1 font-mono text-[11px] text-muted-foreground tabular-nums" data-testid="time">{clock(time)} / {clock(duration)}</span>
      </div>
    </div>
  )
}
