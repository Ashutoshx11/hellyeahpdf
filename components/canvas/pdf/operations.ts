import { nanoid } from "nanoid";
import type { Point } from "../types";
import type { PdfFrame, PdfPage } from "./scene";

export function findPage(frames: PdfFrame[], pageId: string) {
  for (const frame of frames) {
    const index = frame.pages.findIndex((p) => p.id === pageId);
    if (index >= 0) return { frame, page: frame.pages[index], index };
  }
  return null;
}

/** Applies `update` to one page. */
export function updatePage(frames: PdfFrame[], pageId: string, update: (page: PdfPage) => PdfPage): PdfFrame[] {
  return frames.map((frame) =>
    frame.pages.some((p) => p.id === pageId)
      ? { ...frame, pages: frame.pages.map((p) => (p.id === pageId ? update(p) : p)) }
      : frame
  );
}

export function updateFramePages(frames: PdfFrame[], frameId: string, update: (page: PdfPage) => PdfPage): PdfFrame[] {
  return frames.map((frame) => (frame.id === frameId ? { ...frame, pages: frame.pages.map(update) } : frame));
}

/** Removes a page; frames left without pages are removed too. */
export function removePage(frames: PdfFrame[], pageId: string): PdfFrame[] {
  return frames
    .map((frame) => ({ ...frame, pages: frame.pages.filter((p) => p.id !== pageId) }))
    .filter((frame) => frame.pages.length > 0);
}

export function insertPages(frames: PdfFrame[], frameId: string, index: number, pages: PdfPage[]): PdfFrame[] {
  return frames.map((frame) => {
    if (frame.id !== frameId) return frame;
    const next = [...frame.pages];
    next.splice(Math.max(0, Math.min(index, next.length)), 0, ...pages);
    return { ...frame, pages: next };
  });
}

/** Moves a page inside its frame, into another frame at `index`, or out into a new frame at `newFrameAt`. */
export function movePage(
  frames: PdfFrame[],
  pageId: string,
  to: { frameId: string; index: number } | { newFrameAt: Point; name: string }
): PdfFrame[] {
  const found = findPage(frames, pageId);
  if (!found) return frames;

  if ("newFrameAt" in to) {
    if (found.frame.pages.length === 1) {
      return frames.map((f) => (f.id === found.frame.id ? { ...f, x: to.newFrameAt.x, y: to.newFrameAt.y } : f));
    }
    const frame: PdfFrame = { id: nanoid(), name: to.name, x: to.newFrameAt.x, y: to.newFrameAt.y, pages: [found.page] };
    return [...removePage(frames, pageId), frame];
  }

  let index = to.index;
  if (to.frameId === found.frame.id) {
    if (index === found.index || index === found.index + 1) return frames;
    if (index > found.index) index -= 1;
  }
  const without = frames.map((f) => (f.id === found.frame.id ? { ...f, pages: f.pages.filter((p) => p.id !== pageId) } : f));
  return insertPages(without, to.frameId, index, [found.page]).filter((f) => f.pages.length > 0);
}

export const clonePage = (page: PdfPage): PdfPage => ({ ...page, id: nanoid() });

export const cloneFrame = (frame: PdfFrame, at: Point, name = frame.name): PdfFrame => ({
  ...frame,
  id: nanoid(),
  name,
  x: at.x,
  y: at.y,
  pages: frame.pages.map(clonePage),
});

export function copyName(name: string, existing: string[]) {
  const base = name.replace(/ copy( \d+)?$/, "");
  let candidate = `${base} copy`;
  for (let n = 2; existing.includes(candidate); n++) candidate = `${base} copy ${n}`;
  return candidate;
}
