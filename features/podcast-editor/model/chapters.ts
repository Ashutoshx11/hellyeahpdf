/**
 * Chapters: markers on the timeline with titles. Saved as a list people can paste into a show's notes (TXT), as
 * Podcasting 2.0 JSON chapters, and inside MP3 files as ID3 CHAP frames (model/id3.ts).
 */

import { clamp, MAX_CHAPTERS, newId, onGrid, type Chapter, type PodcastDocument } from "./document.ts"

const sorted = (chapters: Chapter[]) => [...chapters].sort((a, b) => a.time - b.time || a.id.localeCompare(b.id))

export function addChapter(doc: PodcastDocument, time: number, title?: string): { doc: PodcastDocument; id: string } {
  if (doc.chapters.length >= MAX_CHAPTERS) return { doc, id: "" }
  const at = onGrid(Math.max(0, time))
  // One chapter per moment.
  const existing = doc.chapters.find((chapter) => Math.abs(chapter.time - at) < 0.001)
  if (existing) return { doc, id: existing.id }
  const id = newId("chapter")
  const name = cleanTitle(title ?? "") || `Chapter ${doc.chapters.length + 1}`
  return { doc: { ...doc, chapters: sorted([...doc.chapters, { id, time: at, title: name }]) }, id }
}

export function setChapter(doc: PodcastDocument, id: string, patch: Partial<Pick<Chapter, "time" | "title">>): PodcastDocument {
  return {
    ...doc,
    chapters: sorted(doc.chapters.map((chapter) => {
      if (chapter.id !== id) return chapter
      return {
        ...chapter,
        time: patch.time === undefined ? chapter.time : onGrid(Math.max(0, Number.isFinite(patch.time) ? patch.time : chapter.time)),
        title: patch.title === undefined ? chapter.title : cleanTitle(patch.title) || chapter.title,
      }
    })),
  }
}

export function removeChapter(doc: PodcastDocument, id: string): PodcastDocument {
  return { ...doc, chapters: doc.chapters.filter((chapter) => chapter.id !== id) }
}

export const cleanTitle = (title: string) => title.replace(/\s+/g, " ").trim().slice(0, 200)

/** Each chapter with where it ends: the next one's start, or the end of the episode. Ones past the end are dropped. */
export function chapterSpans(chapters: Chapter[], duration: number) {
  const inside = sorted(chapters).filter((chapter) => chapter.time < duration)
  return inside.map((chapter, index) => ({ ...chapter, end: clamp(inside[index + 1]?.time ?? duration, chapter.time, duration) }))
}

/** 3725.4 → "01:02:05"; "00:00:00" is the start. Whole seconds, as show notes use. */
export function chapterClock(seconds: number) {
  const whole = Math.floor(Math.max(0, seconds))
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  return [hours, minutes, whole % 60].map((part) => String(part).padStart(2, "0")).join(":")
}

/** One line per chapter: "00:00:00 Intro". */
export function chaptersToText(chapters: Chapter[], duration: number) {
  return chapterSpans(chapters, duration).map((chapter) => `${chapterClock(chapter.time)} ${chapter.title}`).join("\n") + "\n"
}

/** Podcasting 2.0 JSON chapters (https://github.com/Podcastindex-org/podcast-namespace, version 1.2.0). */
export function chaptersToJson(chapters: Chapter[], duration: number) {
  return JSON.stringify({
    version: "1.2.0",
    chapters: chapterSpans(chapters, duration).map((chapter) => ({ startTime: round3(chapter.time), endTime: round3(chapter.end), title: chapter.title })),
  }, null, 2) + "\n"
}

const round3 = (value: number) => Math.round(value * 1000) / 1000
