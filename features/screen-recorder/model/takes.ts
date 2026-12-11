/**
 * Several pieces in one video: takes (a screen recording with its own camera and microphone) and title cards, in
 * order on the clip lane.
 *
 * The project keeps one time axis ("source time", as in model/timeline.ts): the clips are laid end to end, each
 * taking its whole length (a take its whole file, a title card its duration). A take's trim only hides its ends, as
 * cuts do, so trimming never moves anything. Reordering, removing or resizing clips moves the clips after it; every
 * timed edit (zooms, cuts, speed, notes, the camera lane, transcript words) belongs to the clip it starts in and moves
 * with it (`relayout`).
 *
 * A project with one take and no title cards needs none of this: `clips` stays unset and the take is
 * `doc.sources` with `doc.trim`, exactly as before.
 */

import type { Clip, Range, Source, TakeClip, TakeSources, Transition } from "./pieces.ts"
import { makeId, type ScreenProject } from "./project.ts"

export type { Clip, TakeClip, TakeSources, TitleClip, Transition } from "./pieces.ts"

const EPSILON = 1e-6
export const MIN_TAKE = 0.2
export const MIN_TITLE = 1
export const MAX_TITLE = 20
export const MAX_FADE = 2

/** A clip where it sits on the project's time axis. */
export type Placed<C extends Clip = Clip> = { clip: C; index: number; start: number; end: number }

export const CUT: Transition = { kind: "cut", duration: 0 }

export const clipSpan = (clip: Clip) => (clip.kind === "take" ? clip.sources.screen.duration : clip.duration)

/** The clips of a project, including a one-take project's take (as an implied clip). */
export function clipsOf(doc: Pick<ScreenProject, "clips" | "sources" | "trim" | "name">): Clip[] {
  if (doc.clips?.length) return doc.clips
  const screen = doc.sources.screen
  if (!screen) return []
  return [{ id: `take-${screen.id}`, kind: "take", name: doc.name, sources: { screen, camera: doc.sources.camera, mic: doc.sources.mic }, in: doc.trim.start, out: doc.trim.end, transition: CUT }]
}

/** Whether the project is made of clips (more than its one take). */
export const hasClips = (doc: Pick<ScreenProject, "clips">) => Boolean(doc.clips?.length)

export function placeClips(clips: Clip[]): Placed[] {
  let at = 0
  return clips.map((clip, index) => {
    const start = at
    at += clipSpan(clip)
    return { clip, index, start, end: at }
  })
}

export const totalSpan = (clips: Clip[]) => clips.reduce((sum, clip) => sum + clipSpan(clip), 0)

/** The clip at a time (a time on a join belongs to the clip that starts there). */
export function clipAt(placed: Placed[], time: number): Placed | null {
  if (!placed.length) return null
  if (time < placed[0].start) return placed[0]
  return placed.find((item) => time < item.end - EPSILON) ?? placed[placed.length - 1]
}

/** The ends of takes their trim hides, as cuts on the project's time axis. */
export function clipCuts(doc: Pick<ScreenProject, "clips">): { start: number; end: number }[] {
  if (!doc.clips?.length) return []
  const cuts: { start: number; end: number }[] = []
  for (const { clip, start, end } of placeClips(doc.clips)) {
    if (clip.kind !== "take") continue
    if (clip.in > EPSILON) cuts.push({ start, end: start + clip.in })
    if (start + clip.out < end - EPSILON) cuts.push({ start: start + clip.out, end })
  }
  return cuts
}

/** Where one clip ends and the next begins (the finished video's parts are split there). */
export function clipBounds(doc: Pick<ScreenProject, "clips">): number[] {
  if (!doc.clips?.length) return []
  return placeClips(doc.clips).slice(1).map((item) => item.start)
}

/** A take's files with their offsets on the project's time axis (the screen's offset is where the take starts). */
export function placedSources(placed: Placed<TakeClip>): Source[] {
  const { screen, camera, mic } = placed.clip.sources
  return [
    { ...screen, offset: placed.start },
    ...(camera ? [{ ...camera, offset: placed.start + camera.offset }] : []),
    ...(mic ? [{ ...mic, offset: placed.start + mic.offset }] : []),
  ]
}

/** Every file the clips use. */
export function clipSourceList(doc: Pick<ScreenProject, "clips">): Source[] {
  return (doc.clips ?? []).flatMap((clip) => (clip.kind === "take" ? [clip.sources.screen, clip.sources.camera, clip.sources.mic].filter((source): source is Source => source !== null) : []))
}

export const isTake = (placed: Placed | null): placed is Placed<TakeClip> => placed?.clip.kind === "take"

/* ----------------------------------------------------------------- editing */

/** Turns a one-take project into one made of clips (no-op when it already is). */
export function toClips(doc: ScreenProject): ScreenProject {
  if (doc.clips?.length) return doc
  const clips = clipsOf(doc)
  return { ...doc, clips, trim: { start: 0, end: totalSpan(clips) } }
}

type Mapped = { time: number; clip: Placed }

/**
 * Lays the clips out again after they were reordered, removed, added or resized, moving every timed edit with the
 * clip it starts in. An edit keeps its length but ends with its clip; edits on a removed clip go.
 */
export function relayout(doc: ScreenProject, next: Clip[]): ScreenProject {
  const before = placeClips(clipsOf(doc))
  const after = new Map(placeClips(next).map((item) => [item.clip.id, item]))
  const map = (time: number): Mapped | null => {
    const old = before.find((item) => time >= item.start - EPSILON && time < item.end - EPSILON) ?? (time >= (before.at(-1)?.end ?? 0) - EPSILON ? before.at(-1) : undefined)
    const now = old && after.get(old.clip.id)
    if (!old || !now) return null
    return { time: Math.min(now.end, Math.max(now.start, time - old.start + now.start)), clip: now }
  }
  const range = <T extends Range>(item: T): T | null => {
    const at = map(item.start)
    if (!at) return null
    const end = Math.min(at.clip.end, at.time + (item.end - item.start))
    return end - at.time >= 0.05 ? { ...item, start: at.time, end } : null
  }
  const ranges = <T extends Range>(list: T[]) => list.flatMap((item) => { const moved = range(item); return moved ? [moved] : [] }).sort((a, b) => a.start - b.start)
  const total = totalSpan(next)
  const firstTake = next.find((clip): clip is TakeClip => clip.kind === "take")
  const moved = <T extends { start: number; end: number }>(item: T): T[] => {
    const at = map(item.start)
    return at ? [{ ...item, start: at.time, end: at.time + (item.end - item.start) }] : []
  }
  const translation = doc.transcript?.translation
  const transcript = doc.transcript && {
    ...doc.transcript,
    words: doc.transcript.words.flatMap(moved),
    // A translation's cues are in source time too (model/captions-style.ts), so they move with their take.
    ...(translation ? { translation: { ...translation, cues: translation.cues.flatMap(moved) } } : {}),
  }
  return {
    ...doc,
    clips: next,
    sources: firstTake ? { ...firstTake.sources } : { screen: null, camera: null, mic: null },
    trim: { start: 0, end: total },
    cuts: ranges(doc.cuts),
    speeds: ranges(doc.speeds),
    zooms: ranges(doc.zooms),
    annotations: ranges(doc.annotations),
    cameraHidden: ranges(doc.cameraHidden),
    cameraLayouts: doc.cameraLayouts ? ranges(doc.cameraLayouts) : doc.cameraLayouts,
    clicks: doc.clicks ? ranges(doc.clicks) : doc.clicks,
    transcript,
  }
}

/** Adds clips after `index` (at the end by default). */
export function insertClips(doc: ScreenProject, clips: Clip[], index = clipsOf(doc).length): ScreenProject {
  const list = [...clipsOf(doc)]
  list.splice(Math.max(0, Math.min(list.length, index)), 0, ...clips)
  return relayout(toClips(doc), list)
}

export function moveClip(doc: ScreenProject, id: string, to: number): ScreenProject {
  const list = [...clipsOf(doc)]
  const from = list.findIndex((clip) => clip.id === id)
  if (from < 0) return doc
  const target = Math.max(0, Math.min(list.length - 1, to))
  if (target === from) return doc
  const [clip] = list.splice(from, 1)
  list.splice(target, 0, clip)
  // Whatever comes first starts straight away.
  if (list[0].transition.kind !== "cut") list[0] = { ...list[0], transition: CUT }
  return relayout(toClips(doc), list)
}

export function removeClip(doc: ScreenProject, id: string): ScreenProject {
  const list = clipsOf(doc).filter((clip) => clip.id !== id)
  if (list.length && list[0].transition.kind !== "cut") list[0] = { ...list[0], transition: CUT }
  return relayout(toClips(doc), list)
}

/** Changes one clip (its trim, a title's duration or text, its transition); the clips after it move if it got longer or shorter. */
export function updateClip(doc: ScreenProject, id: string, change: (clip: Clip) => Clip): ScreenProject {
  const list = clipsOf(doc).map((clip, index) => {
    if (clip.id !== id) return clip
    const next = change(clip)
    return index === 0 ? { ...next, transition: CUT } : next
  })
  return relayout(toClips(doc), list)
}

/** Sets a take's kept part, at least MIN_TAKE long and inside its file. */
export function trimTake(clip: TakeClip, from: number, to: number): TakeClip {
  const length = clip.sources.screen.duration
  const start = Math.max(0, Math.min(from, length - MIN_TAKE))
  const end = Math.min(length, Math.max(to, start + MIN_TAKE))
  return { ...clip, in: start, out: end }
}

export const titleDuration = (seconds: number) => Math.max(MIN_TITLE, Math.min(MAX_TITLE, Math.round(seconds * 10) / 10))

export function makeTake(sources: TakeSources, name: string): TakeClip {
  return { id: makeId(), kind: "take", name, sources, in: 0, out: sources.screen.duration, transition: CUT }
}

/* ------------------------------------------------------------- transitions */

/** Where two clips meet in the finished video, and how. Times are program seconds; `fromTime`/`toTime` are the frames held while they blend. */
export type Join = { program: number; fade: number; from: Placed; to: Placed; fromTime: number; toTime: number }

type Seg = { sourceStart: number; sourceEnd: number; programStart: number; programEnd: number }

/** The joins between clips that are both in the finished video. A crossfade is never longer than either side. */
export function joins(doc: Pick<ScreenProject, "clips">, segs: Seg[]): Join[] {
  if (!doc.clips?.length) return []
  const placed = placeClips(doc.clips)
  const shown = placed.map((item) => {
    const inside = segs.filter((segment) => segment.sourceStart >= item.start - EPSILON && segment.sourceEnd <= item.end + EPSILON)
    return inside.length ? { item, first: inside[0], last: inside[inside.length - 1], length: inside.reduce((sum, segment) => sum + segment.programEnd - segment.programStart, 0) } : null
  }).filter((entry) => entry !== null)
  const result: Join[] = []
  for (let index = 1; index < shown.length; index++) {
    const from = shown[index - 1]
    const to = shown[index]
    const transition = to.item.clip.transition
    const fade = transition.kind === "fade" ? Math.min(transition.duration, MAX_FADE, from.length, to.length) : 0
    result.push({ program: to.first.programStart, fade, from: from.item, to: to.item, fromTime: Math.max(from.last.sourceStart, from.last.sourceEnd - 1e-3), toTime: to.first.sourceStart })
  }
  return result
}

/**
 * What to show at a program time: the clip playing, and during a crossfade the other clip's held frame on top
 * with its weight (0–1). The outgoing clip plays on to its last frame while the next one's first frame fades in,
 * then the next one plays while the last frame fades out, so the video doesn't get longer.
 */
export type FrameView = { blend: { clip: Placed; time: number; weight: number } | null }

export function blendAt(list: Join[], program: number): FrameView["blend"] {
  for (const join of list) {
    if (join.fade <= 0) continue
    const from = join.program - join.fade / 2
    const to = join.program + join.fade / 2
    if (program < from || program >= to) continue
    const progress = (program - from) / join.fade
    return program < join.program ? { clip: join.to, time: join.toTime, weight: progress } : { clip: join.from, time: join.fromTime, weight: 1 - progress }
  }
  return null
}

/** How loud the clips' own sound is at a program time: it dips through silence across a crossfade. */
export function joinGain(list: Join[], program: number) {
  let gain = 1
  for (const join of list) {
    if (join.fade <= 0) continue
    const distance = Math.abs(program - join.program)
    if (distance < join.fade / 2) gain = Math.min(gain, distance / (join.fade / 2))
  }
  return gain
}

/** Where the first take (the project's `sources`) starts on the project's time axis: after any intro card. */
export function firstTakeStart(doc: Pick<ScreenProject, "clips">) {
  return placeClips(doc.clips ?? []).find((item) => item.clip.kind === "take")?.start ?? 0
}
