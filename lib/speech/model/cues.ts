/**
 * Transcript segments and subtitle cues: turning Whisper's chunks into cues, editing them (text, timing, merge,
 * split, line length) and writing them as TXT, SRT, WebVTT or JSON. Plain data, no DOM: tested in Node.
 */

export type Cue = {
  /** Seconds from the start of the media. */
  start: number
  end: number
  text: string
}

/** What Whisper (transformers.js) returns with `return_timestamps: true`. The last end can be missing. */
export type WhisperChunk = { text: string; timestamp: [number, number | null] }

/** The shortest a cue may be after nudging or splitting, in seconds. */
export const MIN_CUE_SECONDS = 0.2
/** How far one nudge moves a cue's start or end. */
export const NUDGE_SECONDS = 0.1
export const LINE_LENGTH = { min: 16, max: 80, default: 42 } as const

const round3 = (value: number) => Math.round(value * 1000) / 1000
const clean = (text: string) => text.replace(/\s+/g, " ").trim()

/**
 * Cues from Whisper's chunks: whitespace tidied, empty ones dropped, a missing end filled from the next start or
 * the media's length, and times kept in order and inside the media.
 */
export function cuesFromChunks(chunks: WhisperChunk[], duration: number): Cue[] {
  const cues: Cue[] = []
  chunks.forEach((chunk, index) => {
    const text = clean(chunk.text)
    if (!text) return
    const next = chunks.slice(index + 1).find((item) => clean(item.text))
    const previousEnd = cues.at(-1)?.end ?? 0
    const start = Math.min(Math.max(chunk.timestamp[0] ?? previousEnd, previousEnd), duration)
    let end = chunk.timestamp[1] ?? next?.timestamp[0] ?? duration
    if (!Number.isFinite(end) || end > duration) end = duration
    if (end - start < MIN_CUE_SECONDS) end = Math.min(duration, start + MIN_CUE_SECONDS)
    if (end <= start) return
    cues.push({ start: round3(start), end: round3(end), text })
  })
  return cues
}

/* ------------------------------------------------------------------ lines */

/** Greedy word wrap: lines of at most `max` characters, a longer single word on its own line. */
export function wrapText(text: string, max: number): string[] {
  const lines: string[] = []
  let line = ""
  for (const word of clean(text).split(" ").filter(Boolean)) {
    if (!line) line = word
    else if (line.length + 1 + word.length <= max) line += ` ${word}`
    else {
      lines.push(line)
      line = word
    }
  }
  if (line) lines.push(line)
  return lines
}

/**
 * Splits cues whose text needs more than `maxLines` lines of `maxChars` into several cues, sharing the time by
 * the number of characters in each part. Cues that already fit are kept as they are.
 */
export function fitCues(cues: Cue[], maxChars: number, maxLines = 2): Cue[] {
  return cues.flatMap((cue) => {
    const lines = wrapText(cue.text, maxChars)
    if (lines.length <= maxLines) return [cue]
    const parts: string[] = []
    for (let index = 0; index < lines.length; index += maxLines) parts.push(lines.slice(index, index + maxLines).join(" "))
    return shareTime(cue, parts)
  })
}

/** Gives each part a slice of the cue's time in proportion to its length. */
function shareTime(cue: Cue, parts: string[]): Cue[] {
  const total = parts.reduce((sum, part) => sum + part.length, 0) || 1
  const span = cue.end - cue.start
  let start = cue.start
  return parts.map((text, index) => {
    const end = index === parts.length - 1 ? cue.end : round3(start + (span * text.length) / total)
    const piece = { start: round3(start), end, text }
    start = end
    return piece
  })
}

/* ------------------------------------------------------------------ edits */

export function setCueText(cues: Cue[], index: number, text: string): Cue[] {
  return cues.map((cue, at) => (at === index ? { ...cue, text } : cue))
}

/**
 * Moves one edge of a cue by `delta` seconds. It never crosses its neighbours, never makes the cue shorter than
 * MIN_CUE_SECONDS and stays within 0 and the media's length.
 */
export function nudgeCue(cues: Cue[], index: number, edge: "start" | "end", delta: number, duration: number): Cue[] {
  const cue = cues[index]
  if (!cue) return cues
  if (edge === "start") {
    const low = Math.max(0, cues[index - 1]?.end ?? 0)
    const high = cue.end - MIN_CUE_SECONDS
    if (high < low) return cues
    return cues.map((item, at) => (at === index ? { ...item, start: round3(Math.min(high, Math.max(low, cue.start + delta))) } : item))
  }
  const low = cue.start + MIN_CUE_SECONDS
  const high = Math.min(duration, cues[index + 1]?.start ?? duration)
  if (high < low) return cues
  return cues.map((item, at) => (at === index ? { ...item, end: round3(Math.min(high, Math.max(low, cue.end + delta))) } : item))
}

/** Joins a cue with the one after it: the first one's start, the second one's end, both texts. */
export function mergeWithNext(cues: Cue[], index: number): Cue[] {
  const cue = cues[index]
  const next = cues[index + 1]
  if (!cue || !next) return cues
  const merged = { start: cue.start, end: next.end, text: clean(`${cue.text} ${next.text}`) }
  return [...cues.slice(0, index), merged, ...cues.slice(index + 2)]
}

/**
 * Splits a cue in two at the word break nearest its middle (or at `at`, a character position), sharing its time
 * by length. A single word, or a cue too short to make two, is left as it is.
 */
export function splitCue(cues: Cue[], index: number, at?: number): Cue[] {
  const cue = cues[index]
  if (!cue || cue.end - cue.start < MIN_CUE_SECONDS * 2) return cues
  const text = clean(cue.text)
  const breaks = [...text.matchAll(/ /g)].map((match) => match.index!)
  if (!breaks.length) return cues
  const target = at ?? text.length / 2
  const cut = breaks.reduce((best, position) => (Math.abs(position - target) < Math.abs(best - target) ? position : best))
  const first = text.slice(0, cut)
  const second = text.slice(cut + 1)
  const share = first.length / (first.length + second.length)
  const middle = Math.min(cue.end - MIN_CUE_SECONDS, Math.max(cue.start + MIN_CUE_SECONDS, round3(cue.start + (cue.end - cue.start) * share)))
  return [...cues.slice(0, index), { start: cue.start, end: middle, text: first }, { start: middle, end: cue.end, text: second }, ...cues.slice(index + 1)]
}

export function removeCue(cues: Cue[], index: number): Cue[] {
  return cues.filter((_, at) => at !== index)
}

/** The cue showing at `time`, or -1. */
export function activeCueIndex(cues: Cue[], time: number) {
  return cues.findIndex((cue) => time >= cue.start && time < cue.end)
}

/* --------------------------------------------------------------- formats */

/** 3725.5 → "01:02:05,500" for SRT (","), "01:02:05.500" for WebVTT ("."). */
export function formatTimestamp(seconds: number, separator: "," | "." = ","): string {
  const total = Math.max(0, Math.round(seconds * 1000))
  const ms = total % 1000
  const s = Math.floor(total / 1000) % 60
  const m = Math.floor(total / 60_000) % 60
  const h = Math.floor(total / 3_600_000)
  const pad = (value: number, size = 2) => String(value).padStart(size, "0")
  return `${pad(h)}:${pad(m)}:${pad(s)}${separator}${pad(ms, 3)}`
}

/** "1:02:05" or "2:05": short times for the screen and plain-text transcripts. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const s = total % 60
  const m = Math.floor(total / 60) % 60
  const h = Math.floor(total / 3600)
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`
}

type LineOptions = { maxChars?: number }

const cueLines = (cue: Cue, { maxChars }: LineOptions) => (maxChars ? wrapText(cue.text, maxChars) : [clean(cue.text)])
/** A blank line ends a cue in both formats, and "-->" starts a timing line in WebVTT, so neither may appear in text. */
const safeLine = (line: string) => line.replace(/-->/g, "→")
const usable = (cues: Cue[]) => cues.filter((cue) => clean(cue.text) && cue.end > cue.start)

export function toSrt(cues: Cue[], options: LineOptions = {}): string {
  return usable(cues)
    .map((cue, index) => `${index + 1}\n${formatTimestamp(cue.start, ",")} --> ${formatTimestamp(cue.end, ",")}\n${cueLines(cue, options).map(safeLine).join("\n")}\n`)
    .join("\n")
}

export function toVtt(cues: Cue[], options: LineOptions = {}): string {
  const body = usable(cues)
    .map((cue) => `${formatTimestamp(cue.start, ".")} --> ${formatTimestamp(cue.end, ".")}\n${cueLines(cue, options).map(safeLine).join("\n")}\n`)
    .join("\n")
  return `WEBVTT\n\n${body}`
}

/** One segment per line, optionally with its start time: "[0:05] Hello there." */
export function toText(cues: Cue[], { timestamps = false } = {}): string {
  const lines = usable(cues).map((cue) => (timestamps ? `[${formatClock(cue.start)}] ${clean(cue.text)}` : clean(cue.text)))
  return lines.length ? `${lines.join("\n")}\n` : ""
}

export type TranscriptInfo = { model: string; language: string | null; task: "transcribe" | "translate"; duration: number; source: string }

export function toJson(cues: Cue[], info: TranscriptInfo): string {
  const segments = usable(cues).map((cue) => ({ start: cue.start, end: cue.end, text: clean(cue.text) }))
  return `${JSON.stringify({ ...info, text: segments.map((segment) => segment.text).join(" "), segments }, null, 2)}\n`
}

/** Reads SRT or WebVTT back into cues (used to check what we write). Cue settings and styling are ignored. */
export function parseSubtitles(source: string): Cue[] {
  const toSeconds = (stamp: string) => {
    const parts = stamp.trim().replace(",", ".").split(":").map(Number)
    while (parts.length < 3) parts.unshift(0)
    return parts[0] * 3600 + parts[1] * 60 + parts[2]
  }
  return source
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .flatMap((block) => {
      const lines = block.split("\n").filter((line) => line.trim() !== "")
      const timing = lines.findIndex((line) => line.includes("-->"))
      if (timing < 0) return []
      const [from, to] = lines[timing].split("-->")
      return [{ start: round3(toSeconds(from)), end: round3(toSeconds(to.trim().split(/\s+/)[0])), text: lines.slice(timing + 1).join("\n") }]
    })
}

/**
 * Cues from an SRT or WebVTT file someone opens: tags (`<i>`, `<c.red>`, `{\an8}`) removed, lines joined (the editor
 * wraps them again), cues without text or with times out of order dropped, and the rest sorted by start.
 */
export function importSubtitles(source: string): Cue[] {
  return parseSubtitles(source.replace(/^﻿/, ""))
    .map((cue) => ({ ...cue, text: clean(cue.text.replace(/<[^>]*>/g, "").replace(/\{\\[^}]*\}/g, "")) }))
    .filter((cue) => Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.start >= 0 && cue.end > cue.start && cue.text)
    .sort((a, b) => a.start - b.start)
}
