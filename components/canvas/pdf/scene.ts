import type { Point } from "../types";

export interface PdfPage {
  id: string;
  sourceId: string;
  pageIndex: number;
  width: number;
  height: number;
}

export interface PdfFrame {
  id: string;
  name: string;
  x: number;
  y: number;
  pages: PdfPage[];
}

export type DocSelection =
  | { kind: "frame"; frameId: string }
  | { kind: "page"; frameId: string; pageId: string }
  | null;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FrameLayout {
  frame: PdfFrame;
  box: Rect;
  pages: { page: PdfPage; rect: Rect }[];
}

export const FRAME_PADDING = 40;
export const PAGE_GAP = 24;
export const FRAME_GAP = 120;
/** Space above a frame used by its label, in screen pixels. */
export const LABEL_HEIGHT_PX = 30;

export function layoutFrame(frame: PdfFrame): FrameLayout {
  const contentWidth = Math.max(0, ...frame.pages.map((p) => p.width));
  const width = contentWidth + FRAME_PADDING * 2;
  let cursor = frame.y + FRAME_PADDING;
  const pages = frame.pages.map((page) => {
    const rect = { x: frame.x + (width - page.width) / 2, y: cursor, width: page.width, height: page.height };
    cursor += page.height + PAGE_GAP;
    return { page, rect };
  });
  const height = Math.max(cursor - PAGE_GAP + FRAME_PADDING - frame.y, FRAME_PADDING * 2);
  return { frame, box: { x: frame.x, y: frame.y, width, height }, pages };
}

const contains = (rect: Rect, p: Point) =>
  p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height;

export function hitTestFrames(layouts: FrameLayout[], point: Point, zoom: number): DocSelection {
  const labelHeight = LABEL_HEIGHT_PX / zoom;
  for (let i = layouts.length - 1; i >= 0; i--) {
    const layout = layouts[i];
    const hitPage = layout.pages.find(({ rect }) => contains(rect, point));
    if (hitPage) return { kind: "page", frameId: layout.frame.id, pageId: hitPage.page.id };
    const withLabel = { ...layout.box, y: layout.box.y - labelHeight, height: layout.box.height + labelHeight };
    if (contains(withLabel, point)) return { kind: "frame", frameId: layout.frame.id };
  }
  return null;
}

/** Where the "Drag and drop here" slot sits: to the right of everything, or centered on the origin. */
export function dropSlotRect(layouts: FrameLayout[], zoom: number): Rect {
  // Never smaller than ~160px on screen, so it stays readable when zoomed out.
  const width = Math.max(240, 160 / zoom);
  const height = width * (7 / 6);
  if (layouts.length === 0) return { x: -width / 2, y: -height / 2, width, height };
  const right = Math.max(...layouts.map((l) => l.box.x + l.box.width));
  const top = Math.min(...layouts.map((l) => l.box.y));
  return { x: right + FRAME_GAP * 0.6, y: top + FRAME_PADDING * 2, width, height };
}

/** Top-left for the next imported frame. */
export function nextFramePosition(layouts: FrameLayout[]): Point {
  if (layouts.length === 0) return { x: 0, y: 0 };
  const right = Math.max(...layouts.map((l) => l.box.x + l.box.width));
  const top = Math.min(...layouts.map((l) => l.box.y));
  return { x: right + FRAME_GAP, y: top };
}

const PAGE_SIZES: { name: string; width: number; height: number }[] = [
  { name: "A3", width: 842, height: 1191 },
  { name: "A4", width: 595, height: 842 },
  { name: "A5", width: 420, height: 595 },
  { name: "Letter", width: 612, height: 792 },
  { name: "Legal", width: 612, height: 1008 },
  { name: "Tabloid", width: 792, height: 1224 },
];

export function describePageSize(width: number, height: number) {
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  const match = PAGE_SIZES.find((s) => Math.abs(s.width - short) < 3 && Math.abs(s.height - long) < 3);
  const orientation = width > height ? "Landscape" : width === height ? "Square" : "Portrait";
  return match ? `${match.name} · ${orientation}` : `Custom · ${orientation}`;
}
