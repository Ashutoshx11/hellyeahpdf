import type { PageText } from "@/lib/pdf-engine/protocol";
import type { Rect } from "./scene";

export interface SearchHit {
  frameId: string;
  pageId: string;
  /** One rect per line the match spans, in the page's source points (unrotated, top-left origin). */
  rects: Rect[];
  text: string;
}

const normalizeQuery = (query: string) => query.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Text with whitespace runs (including the line breaks PDFium synthesizes) collapsed to one space,
 * lower-cased, plus the index of the original character behind each normalized one.
 */
function normalizeText(text: string) {
  let out = "";
  const origin: number[] = [];
  let lastSpace = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/\s/.test(ch) || ch === "\u0002") {
      if (lastSpace) continue;
      out += " ";
      origin.push(i);
      lastSpace = true;
    } else {
      out += ch.toLowerCase();
      origin.push(i);
      lastSpace = false;
    }
  }
  return { out, origin };
}

const normalized = new WeakMap<PageText, ReturnType<typeof normalizeText>>();

/** Character ranges [start, end) of `query` in a page's text. */
export function findMatches(page: PageText, query: string): [number, number][] {
  const needle = normalizeQuery(query);
  if (!needle) return [];
  let norm = normalized.get(page);
  if (!norm) {
    norm = normalizeText(page.text);
    normalized.set(page, norm);
  }
  const ranges: [number, number][] = [];
  for (let at = norm.out.indexOf(needle); at >= 0; at = norm.out.indexOf(needle, at + needle.length)) {
    ranges.push([norm.origin[at], norm.origin[at + needle.length - 1] + 1]);
  }
  return ranges;
}

/** Merges the boxes of characters [start, end) into one rect per line. */
export function rangeRects(page: PageText, start: number, end: number): Rect[] {
  const rects: Rect[] = [];
  for (let i = start; i < end; i++) {
    const width = page.boxes[i * 4 + 2];
    const height = page.boxes[i * 4 + 3];
    if (width <= 0 && height <= 0) continue;
    const box = { x: page.boxes[i * 4], y: page.boxes[i * 4 + 1], width, height };
    const last = rects[rects.length - 1];
    const overlap = last ? Math.min(last.y + last.height, box.y + box.height) - Math.max(last.y, box.y) : 0;
    if (last && overlap > Math.min(last.height, box.height) * 0.5) {
      const x = Math.min(last.x, box.x);
      const y = Math.min(last.y, box.y);
      last.width = Math.max(last.x + last.width, box.x + box.width) - x;
      last.height = Math.max(last.y + last.height, box.y + box.height) - y;
      last.x = x;
      last.y = y;
    } else {
      rects.push(box);
    }
  }
  return rects;
}

/** The text of characters [start, end), with PDFium's synthesized line breaks kept. */
export const rangeText = (page: PageText, start: number, end: number) => page.text.slice(start, end).replace(/\r\n?/g, "\n");
