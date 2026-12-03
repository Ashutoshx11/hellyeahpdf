"use client"

/**
 * The media timelines' building blocks (Video Editor, Podcast Editor): ruler, lanes, clips and their trim handles,
 * playhead and snapping guide. Each editor keeps its own layout, data and drag logic and draws with these.
 *
 * The look follows OpenScreen's V4 timeline (https://github.com/siddharthvaddem/openscreen, MIT, copyright
 * Siddharth Vaddem and OpenScreen contributors; see NOTICE.md): ticks hanging from the top of the ruler with the
 * labels under them, a pin-headed playhead sitting above the labels, soft rounded lane bands, and "candy" clips (a
 * gentle gradient in the clip's colour, a faint glow under it, dark ink on top) selected with a halo ring.
 *
 * Sizes come from CSS variables the editor sets on the timeline: `--ruler` (ruler height) and `--lane` (lane height).
 * Colours come from the `--timeline-*` tokens in app/globals.css.
 */

import * as React from "react"

import { cn } from "@/lib/utils"

import { rulerLabel, rulerTicks, timeToPx } from "@/lib/media/model/timeline-scale"

/** Space before time zero, so the first label and the playhead's head aren't cut off at the edge. */
export const TIMELINE_GUTTER = 16
/** Height of the band above the ticks that the playhead's head sits in. */
export const PLAYHEAD_HEAD = 12

/* ------------------------------------------------------------ ruler */

export const RulerTicks = React.memo(function RulerTicks({ zoom, from, to }: { zoom: number; from: number; to: number }) {
  const { major, ticks } = rulerTicks(from, to, zoom)
  return ticks.map((tick) => (
    <span
      key={tick.time}
      aria-hidden="true"
      className={cn("pointer-events-none absolute w-px", tick.major ? "h-2 bg-[var(--timeline-tick-major)]" : "h-1 bg-[var(--timeline-tick)]")}
      style={{ left: timeToPx(tick.time, zoom), top: PLAYHEAD_HEAD }}
    >
      {tick.major && (
        // Labels sit centred under their tick, except 0:00: centred, the playhead parked at the start would strike it
        // through and the gutter would clip its first digit, so it starts just right of the line instead.
        <span className={cn("absolute top-2.5 text-[11px] leading-3 whitespace-nowrap text-muted-foreground tabular-nums", tick.time === 0 ? "left-1.5" : "left-0 -translate-x-1/2")} data-ruler-label={tick.time}>{rulerLabel(tick.time, major)}</span>
      )}
    </span>
  ))
})

type RulerProps = React.HTMLAttributes<HTMLDivElement> & { zoom: number; from: number; to: number }

/**
 * The time ruler. Editors make it the playhead's slider (role="slider", arrow keys, Home and End) and pass marks such
 * as chapters as children.
 */
export const Ruler = React.forwardRef<HTMLDivElement, RulerProps>(function Ruler({ zoom, from, to, className, style, children, ...rest }, ref) {
  return (
    <div
      ref={ref}
      className={cn("relative cursor-text touch-none border-b border-border/70 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", className)}
      style={{ height: "var(--ruler)", ...style }}
      {...rest}
    >
      <RulerTicks zoom={zoom} from={from} to={to} />
      {children}
    </div>
  )
})

/* ------------------------------------------------------------ playhead and guide */

/** The playhead's pin: a rounded tab tapering to a point that lands on the top of the line. */
export function PlayheadHead({ x, className }: { x: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("pointer-events-none absolute top-0 z-30 h-[13px] w-3 -translate-x-1/2 rounded-[3px] bg-[var(--timeline-playhead)] [clip-path:polygon(0_0,100%_0,100%_60%,50%_100%,0_60%)]", className)}
      style={{ left: x }}
    />
  )
}

/** The playhead: a 2 px line with a thin keyline in the page colour and a soft glow, so it stays findable over light and dark clips alike (and over violet titles), and its pin. */
export function Playhead({ x, time, className, head = true, testId = "playhead" }: {
  x: number
  time: number
  head?: boolean
  /** `null` for a second copy (a pin kept in a sticky ruler), so tests and tools find one playhead. */
  testId?: string | null
  className?: string
}) {
  return (
    <div className={cn("pointer-events-none absolute top-0 bottom-0 z-20", className)} style={{ left: x }} data-testid={testId ?? undefined} data-time={testId ? time.toFixed(3) : undefined} aria-hidden="true">
      <span className="absolute bottom-0 -left-px w-0.5 rounded-full bg-[var(--timeline-playhead)] shadow-[0_0_0_1px_color-mix(in_oklab,var(--background)_70%,transparent),0_0_10px_color-mix(in_oklab,var(--timeline-playhead)_45%,transparent)]" style={{ top: head ? PLAYHEAD_HEAD - 1 : 0 }} />
      {head && <PlayheadHead x={0} />}
    </div>
  )
}

/** Where a dragged edge snapped. */
export function SnapGuide({ x, className }: { x: number; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute top-0 bottom-0 z-[15] w-0.5 -translate-x-1/2 rounded-full bg-[var(--timeline-snap)] shadow-[0_0_6px_color-mix(in_oklab,var(--timeline-snap)_60%,transparent)]", className)}
      style={{ left: x }}
      data-testid="snap-guide"
    />
  )
}

/* ------------------------------------------------------------ lanes */

type LaneProps = React.HTMLAttributes<HTMLDivElement> & { active?: boolean; locked?: boolean; dimmed?: boolean }

/**
 * One track's lane: a rounded band, inset a little top and bottom so neighbouring lanes read as separate rows without
 * rules between them. The band ignores the pointer, so a press on the lane itself still lands on the lane.
 */
export const Lane = React.forwardRef<HTMLDivElement, LaneProps>(function Lane({ active, locked, dimmed, className, children, ...rest }, ref) {
  return (
    <div ref={ref} className={cn("relative", dimmed && "opacity-50", className)} {...rest}>
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-x-0 inset-y-[3px] rounded-lg transition-colors",
          active ? "bg-[var(--timeline-lane-active)]" : "bg-[var(--timeline-lane)]",
          locked && "[background-image:repeating-linear-gradient(135deg,transparent_0,transparent_6px,var(--timeline-tick)_6px,var(--timeline-tick)_7px)]",
        )}
      />
      {children}
    </div>
  )
})

/* ------------------------------------------------------------ clips */

export type ClipTone = "sky" | "violet" | "amber" | "mint" | "coral"

type ClipProps = React.HTMLAttributes<HTMLDivElement> & {
  left: number
  width: number
  tone: ClipTone
  selected?: boolean
  locked?: boolean
}

/** A clip block: positioned by the caller (pixels from time zero, and width), coloured by `tone`. */
export const TimelineClip = React.forwardRef<HTMLDivElement, ClipProps>(function TimelineClip({ left, width, tone, selected, locked, className, style, children, ...rest }, ref) {
  return (
    <div
      ref={ref}
      aria-pressed={selected}
      className={cn(
        "group/clip absolute top-1.5 bottom-1.5 touch-none overflow-hidden rounded-[9px] text-[var(--timeline-ink)] outline-none select-none",
        "bg-[linear-gradient(180deg,color-mix(in_oklab,var(--clip)_72%,white),var(--clip))]",
        "transition-[box-shadow,filter] duration-150 hover:brightness-[1.04] focus-visible:ring-2 focus-visible:ring-ring",
        selected
          ? "z-[1] shadow-[0_0_0_2px_var(--background),0_0_0_3.5px_var(--foreground)]"
          : "shadow-[0_2px_8px_color-mix(in_oklab,var(--clip)_var(--timeline-glow),transparent)]",
        locked ? "cursor-not-allowed saturate-50" : "cursor-grab active:cursor-grabbing",
        className,
      )}
      style={{ left, width, "--clip": `var(--timeline-${tone})`, ...style } as React.CSSProperties}
      {...rest}
    >
      {children}
    </div>
  )
})

/** A clip's name, in the clip's ink. */
export function ClipLabel({ className, children, ...rest }: React.HTMLAttributes<HTMLSpanElement>) {
  return <span className={cn("pointer-events-none relative z-10 block min-w-0 truncate px-2 text-[11px] leading-4 font-semibold", className)} {...rest}>{children}</span>
}

/** A trim handle on one edge of a clip: an 8 px grab strip whose grip shows on hover and while selected. */
export function ClipHandle({ edge, className, ...rest }: { edge: "start" | "end" } & React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      aria-hidden="true"
      className={cn("absolute inset-y-0 z-20 flex w-2 cursor-ew-resize touch-none items-center justify-center", edge === "start" ? "left-0" : "right-0", className)}
      {...rest}
    >
      <span className="h-3.5 max-h-[60%] w-[3px] rounded-full bg-[var(--timeline-ink)] opacity-0 transition-opacity group-hover/clip:opacity-40 group-aria-pressed/clip:opacity-40" />
    </span>
  )
}
