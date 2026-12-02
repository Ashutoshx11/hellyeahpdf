import type * as React from "react"
import type { StudioId } from "@/lib/registry"

/**
 * Card art for tools without an illustration of their own, drawn for the studio they belong to: photos for Image,
 * a player and film strip for Video, a waveform for Audio, and so on.
 * Same 210 × 170 frame, strokes in currentColor and highlights in --tool-accent as the PDF illustrations.
 */
export function StudioCardGraphic({ studio, className }: { studio: StudioId; className?: string }) {
  const Art = art[studio]
  if (!Art) return null
  return (
    <svg viewBox="0 0 210 170" fill="none" xmlns="http://www.w3.org/2000/svg" className={className ?? "h-full w-full"} aria-hidden="true">
      <defs>
        <linearGradient id={`studio-surface-${studio}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <Art surface={`url(#studio-surface-${studio})`} />
    </svg>
  )
}

type ArtProps = { surface: string }
const ACCENT = "var(--tool-accent, #dd626c)"
const line = { stroke: "currentColor", strokeWidth: 1.5, strokeOpacity: 0.42 } as const

function ImageArt({ surface }: ArtProps) {
  return (
    <>
      {/* A photo behind, tilted the other way */}
      <g transform="rotate(-9 92 78)">
        <rect x="34" y="26" width="104" height="80" rx="10" fill={surface} {...line} />
        <circle cx="112" cy="48" r="7" fill={ACCENT} fillOpacity="0.55" />
        <path d="M 44 96 L 70 64 L 90 86 L 106 70 L 128 96 Z" fill="currentColor" fillOpacity="0.2" />
      </g>
      {/* The photo in front, with crop corners */}
      <g transform="rotate(5 122 92)">
        <rect x="70" y="46" width="112" height="86" rx="10" fill={surface} stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.5" />
        <circle cx="152" cy="68" r="8" fill={ACCENT} fillOpacity="0.95" />
        <path d="M 80 122 L 108 86 L 130 110 L 148 92 L 172 122 Z" fill="currentColor" fillOpacity="0.32" />
        <path d="M 62 58 V 40 H 80 M 190 58 V 40 H 172 M 62 122 V 140 H 80 M 190 122 V 140 H 172" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" strokeOpacity="0.8" />
      </g>
    </>
  )
}

function VideoArt({ surface }: ArtProps) {
  const holes = Array.from({ length: 8 }, (_, index) => 40 + index * 18)
  return (
    <g transform="rotate(-5 105 85)">
      {/* Player */}
      <rect x="30" y="20" width="150" height="96" rx="12" fill={surface} stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.5" />
      <circle cx="105" cy="62" r="18" fill={ACCENT} fillOpacity="0.16" stroke={ACCENT} strokeWidth="1.5" strokeOpacity="0.9" />
      <path d="M 99 53 L 115 62 L 99 71 Z" fill={ACCENT} />
      {/* Scrubber */}
      <rect x="44" y="98" width="122" height="4" rx="2" fill="currentColor" fillOpacity="0.2" />
      <rect x="44" y="98" width="70" height="4" rx="2" fill={ACCENT} fillOpacity="0.85" />
      <circle cx="114" cy="100" r="4.5" fill={ACCENT} />
      {/* Film strip */}
      <rect x="30" y="126" width="150" height="30" rx="5" fill="currentColor" fillOpacity="0.07" {...line} />
      {holes.map((x) => (
        <g key={x}>
          <rect x={x - 3} y="129" width="6" height="4" rx="1" fill="currentColor" fillOpacity="0.35" />
          <rect x={x - 3} y="149" width="6" height="4" rx="1" fill="currentColor" fillOpacity="0.35" />
        </g>
      ))}
      <rect x="40" y="135" width="40" height="12" rx="2" fill="currentColor" fillOpacity="0.16" />
      <rect x="86" y="135" width="40" height="12" rx="2" fill={ACCENT} fillOpacity="0.3" />
      <rect x="132" y="135" width="38" height="12" rx="2" fill="currentColor" fillOpacity="0.16" />
    </g>
  )
}

function AudioArt({ surface }: ArtProps) {
  const heights = [10, 18, 30, 22, 40, 56, 34, 62, 46, 28, 50, 38, 20, 32, 16, 24, 12, 8]
  return (
    <g transform="rotate(-5 105 85)">
      <rect x="26" y="30" width="160" height="104" rx="14" fill={surface} stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.5" />
      {heights.map((height, index) => {
        const x = 40 + index * 7.6
        const played = index < 10
        return <rect key={index} x={x} y={82 - height / 2} width="4" height={height} rx="2" fill={played ? ACCENT : "currentColor"} fillOpacity={played ? 0.85 : 0.3} />
      })}
      {/* Playhead */}
      <path d="M 114 40 V 124" stroke={ACCENT} strokeWidth="1.6" />
      <circle cx="114" cy="40" r="3.5" fill={ACCENT} />
      <rect x="40" y="118" width="26" height="5" rx="2.5" fill="currentColor" fillOpacity="0.3" />
      <rect x="146" y="118" width="26" height="5" rx="2.5" fill="currentColor" fillOpacity="0.3" />
    </g>
  )
}

function WorkflowArt({ surface }: ArtProps) {
  const node = (x: number, y: number, accent = false) => (
    <g>
      <rect x={x} y={y} width="56" height="34" rx="8" fill={accent ? ACCENT : surface} fillOpacity={accent ? 0.16 : 1} stroke={accent ? ACCENT : "currentColor"} strokeWidth="1.5" strokeOpacity={accent ? 0.9 : 0.45} />
      <rect x={x + 8} y={y + 9} width="22" height="5" rx="2.5" fill={accent ? ACCENT : "currentColor"} fillOpacity={accent ? 0.9 : 0.4} />
      <rect x={x + 8} y={y + 19} width="36" height="4" rx="2" fill="currentColor" fillOpacity="0.22" />
    </g>
  )
  return (
    <g transform="rotate(-4 105 85)">
      <path d="M 82 52 C 102 52 98 86 118 86 M 82 52 C 104 52 96 128 118 128" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.4" />
      <path d="M 174 103 C 186 103 186 103 190 103" stroke={ACCENT} strokeWidth="1.6" />
      {node(26, 35)}
      {node(118, 69, true)}
      {node(118, 111)}
      {[[82, 52], [118, 86], [118, 128], [174, 86]].map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="3.5" fill={ACCENT} />)}
    </g>
  )
}

function DesignArt({ surface }: ArtProps) {
  return (
    <g transform="rotate(-6 105 85)">
      <rect x="30" y="22" width="150" height="120" rx="12" fill={surface} stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.5" />
      <circle cx="78" cy="68" r="22" fill={ACCENT} fillOpacity="0.8" />
      <rect x="96" y="52" width="58" height="44" rx="8" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeOpacity="0.4" />
      <path d="M 52 128 L 72 96 L 92 128 Z" fill="currentColor" fillOpacity="0.28" />
      {/* Selection box with handles */}
      <rect x="92" y="48" width="66" height="52" stroke={ACCENT} strokeWidth="1.3" strokeDasharray="4 3" />
      {[[92, 48], [158, 48], [92, 100], [158, 100]].map(([x, y]) => <rect key={`${x}-${y}`} x={x - 3} y={y - 3} width="6" height="6" rx="1" fill="white" stroke={ACCENT} strokeWidth="1.2" />)}
      <path d="M 108 126 C 124 106 146 132 164 112" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.5" />
    </g>
  )
}

function MotionArt({ surface }: ArtProps) {
  const keys = [[44, 110], [86, 58], [130, 92], [168, 44]]
  return (
    <g transform="rotate(-5 105 85)">
      <rect x="28" y="24" width="154" height="118" rx="12" fill={surface} stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.5" />
      {[52, 76, 100, 124].map((y) => <path key={y} d={`M 36 ${y} H 174`} stroke="currentColor" strokeOpacity="0.1" />)}
      <path d="M 44 110 C 62 110 66 58 86 58 C 106 58 110 92 130 92 C 150 92 150 44 168 44" stroke={ACCENT} strokeWidth="2" />
      {keys.map(([x, y]) => <rect key={x} x={x - 5} y={y - 5} width="10" height="10" transform={`rotate(45 ${x} ${y})`} fill="white" stroke={ACCENT} strokeWidth="1.5" />)}
      <path d="M 36 132 H 174" stroke="currentColor" strokeOpacity="0.3" />
      {[44, 66, 88, 110, 132, 154].map((x) => <path key={x} d={`M ${x} 128 V 136`} stroke="currentColor" strokeOpacity="0.3" />)}
    </g>
  )
}

function ProductArt({ surface }: ArtProps) {
  return (
    <>
      <g transform="rotate(-5 95 80)">
        <rect x="22" y="26" width="140" height="98" rx="10" fill={surface} stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.5" />
        <path d="M 22 44 H 162" stroke="currentColor" strokeOpacity="0.35" />
        {[32, 41, 50].map((cx) => <circle key={cx} cx={cx} cy="35" r="2.5" fill="currentColor" fillOpacity="0.4" />)}
        <rect x="36" y="56" width="58" height="8" rx="4" fill={ACCENT} fillOpacity="0.85" />
        <rect x="36" y="70" width="80" height="5" rx="2.5" fill="currentColor" fillOpacity="0.25" />
        <rect x="36" y="80" width="66" height="5" rx="2.5" fill="currentColor" fillOpacity="0.2" />
        <rect x="36" y="96" width="34" height="12" rx="6" fill="currentColor" fillOpacity="0.2" />
      </g>
      <g transform="rotate(6 160 104)">
        <rect x="138" y="58" width="48" height="88" rx="10" fill={surface} stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.55" />
        <rect x="154" y="64" width="16" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="145" y="76" width="34" height="28" rx="5" fill={ACCENT} fillOpacity="0.3" />
        <rect x="145" y="110" width="28" height="4" rx="2" fill="currentColor" fillOpacity="0.25" />
      </g>
    </>
  )
}

function FilesArt({ surface }: ArtProps) {
  return (
    <g transform="rotate(-5 105 85)">
      <rect x="60" y="22" width="76" height="92" rx="8" fill={surface} {...line} transform="rotate(-8 98 68)" />
      <rect x="84" y="18" width="76" height="92" rx="8" fill={surface} {...line} transform="rotate(7 122 64)" />
      <path d="M 30 62 H 82 L 94 74 H 182 V 144 H 30 Z" fill={surface} stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.55" strokeLinejoin="round" />
      <path d="M 30 82 H 182" stroke="currentColor" strokeOpacity="0.25" />
      <rect x="44" y="94" width="44" height="7" rx="3.5" fill={ACCENT} fillOpacity="0.85" />
    </g>
  )
}

const art: Partial<Record<StudioId, (props: ArtProps) => React.ReactElement>> = {
  image: ImageArt,
  video: VideoArt,
  audio: AudioArt,
  workflow: WorkflowArt,
  design: DesignArt,
  motion: MotionArt,
  product: ProductArt,
  files: FilesArt,
}
