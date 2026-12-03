/**
 * The data types the Screen Recorder's project is made of that other model files share without depending on
 * model/project.ts (so the model's imports have no cycles): media files, time ranges, and the pieces of a full
 * video (clips, background music, split-screen stretches). The maths for each lives in model/takes.ts,
 * model/music.ts and model/split.ts.
 */

import type { TitleCard } from "./titles.ts"

export type SourceKind = "screen" | "camera" | "mic"

/** A recorded or imported media file. `offset`: seconds after the screen recording started that this one did. */
export type Source = {
  id: string
  kind: SourceKind
  name: string
  type: string
  size: number
  duration: number
  width: number
  height: number
  hasAudio: boolean
  offset: number
}

export type Range = { id: string; start: number; end: number }

/** How a clip begins: straight after the one before, or crossfading from it over `duration` seconds. */
export type Transition = { kind: "cut" | "fade"; duration: number }
export type TakeSources = { screen: Source; camera: Source | null; mic: Source | null }
/** A recording. `in` and `out`: the part of the screen file kept, seconds into it. */
export type TakeClip = { id: string; kind: "take"; name: string; sources: TakeSources; in: number; out: number; transition: Transition }
export type TitleClip = { id: string; kind: "title"; duration: number; card: TitleCard; transition: Transition }
export type Clip = TakeClip | TitleClip

export type MusicFile = { id: string; name: string; type: string; size: number; duration: number }
export type Ducking = { on: boolean; /** dB the music drops while the voice speaks. */ amount: number; /** Seconds to go down. */ attack: number; /** Seconds to come back. */ release: number }
export type Music = { file: MusicFile; volume: number; fadeIn: number; fadeOut: number; loop: boolean; duck: Ducking }

export type SplitLayout = "side" | "stack"
export type LayoutRegion = Range & { layout: SplitLayout }
