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

/** The given pages in document order (frame by frame, top to bottom). */
export function pagesInOrder(frames: PdfFrame[], pageIds: Iterable<string>) {
  const wanted = new Set(pageIds);
  return frames.flatMap((frame) => frame.pages.flatMap((page, index) => (wanted.has(page.id) ? [{ frame, page, index }] : [])));
}

export function updatePages(frames: PdfFrame[], pageIds: string[], update: (page: PdfPage) => PdfPage): PdfFrame[] {
  const ids = new Set(pageIds);
  return frames.map((frame) =>
    frame.pages.some((p) => ids.has(p.id)) ? { ...frame, pages: frame.pages.map((p) => (ids.has(p.id) ? update(p) : p)) } : frame
  );
}

export function removePages(frames: PdfFrame[], pageIds: string[]): PdfFrame[] {
  const ids = new Set(pageIds);
  return frames.map((frame) => ({ ...frame, pages: frame.pages.filter((p) => !ids.has(p.id)) })).filter((frame) => frame.pages.length > 0);
}

/**
 * Moves (or with `copy`, duplicates) several pages, keeping their document order, to `index` in a frame
 * or into a new frame. Returns the pages as placed (copies have new ids).
 */
export function movePages(
  frames: PdfFrame[],
  pageIds: string[],
  to: { frameId: string; index: number } | { newFrameAt: Point; name: string },
  copy = false
): { frames: PdfFrame[]; pages: PdfPage[] } {
  const picked = pagesInOrder(frames, pageIds);
  if (picked.length === 0) return { frames, pages: [] };
  const pages = picked.map((p) => (copy ? clonePage(p.page) : p.page));
  const ids = new Set(picked.map((p) => p.page.id));
  const remaining = copy ? frames : frames.map((f) => ({ ...f, pages: f.pages.filter((p) => !ids.has(p.id)) }));

  if ("newFrameAt" in to) {
    const frame: PdfFrame = { id: nanoid(), name: to.name, x: to.newFrameAt.x, y: to.newFrameAt.y, pages };
    return { frames: [...remaining.filter((f) => f.pages.length > 0), frame], pages };
  }
  const target = frames.find((f) => f.id === to.frameId);
  if (!target) return { frames, pages: [] };
  // The insertion index counts the target's pages as they were; skip the ones being moved out.
  const index = copy ? to.index : target.pages.slice(0, to.index).filter((p) => !ids.has(p.id)).length;
  const placed = insertPages(remaining, to.frameId, index, pages).filter((f) => f.pages.length > 0);
  return { frames: placed, pages };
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
