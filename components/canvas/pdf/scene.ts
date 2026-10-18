import type { Point } from "../types";
import type { PageEdits } from "@/lib/pdf-engine/protocol";
import type { PageTemplate } from "./templates";

export type PageContent =
  | { type: "pdf"; sourceId: string; pageIndex: number }
  | { type: "image"; imageId: string }
  | { type: "blank"; template?: PageTemplate };

export type PageRotation = 0 | 90 | 180 | 270;

/** Figma-style image adjustments, each in -100..100. */
export interface PageAdjustments {
  exposure: number;
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
}

export const NO_ADJUSTMENTS: PageAdjustments = { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0 };

export interface PdfPage {
  id: string;
  content: PageContent;
  /** Size of the source as it appears unrotated and uncropped, in points. */
  width: number;
  height: number;
  rotation: PageRotation;
  /** Visible region in source points (before rotation). Missing means the whole page. */
  crop?: Rect;
  scale: number;
  adjust?: PageAdjustments;
  /** Object-mode edits to a PDF page's own content (move, recolor, retype, delete). */
  edits?: PageEdits;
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
  /** `pageId` is the primary page (shown in the sidebar); `more` holds other selected pages, in any frame. */
  | { kind: "page"; frameId: string; pageId: string; more?: string[] }
  | null;

export const selectedPageIds = (selection: DocSelection): string[] =>
  selection?.kind === "page" ? [selection.pageId, ...(selection.more ?? [])] : [];

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageLayout {
  page: PdfPage;
  rect: Rect;
  /** True while the page is in crop mode and laid out at its full, uncropped size. */
  uncropped: boolean;
}

export interface FrameLayout {
  frame: PdfFrame;
  box: Rect;
  pages: PageLayout[];
}

export const FRAME_PADDING = 40;
export const PAGE_GAP = 24;
export const FRAME_GAP = 120;
/** Space above a frame used by its label, in screen pixels. */
export const LABEL_HEIGHT_PX = 30;

export function newPage(content: PageContent, width: number, height: number, id: string): PdfPage {
  return { id, content, width, height, rotation: 0, scale: 1 };
}

export const pageCrop = (page: PdfPage): Rect => page.crop ?? { x: 0, y: 0, width: page.width, height: page.height };

export const isAdjusted = (page: PdfPage) =>
  !!page.adjust && Object.values(page.adjust).some((value) => value !== 0);

const quarterTurns = (rotation: PageRotation) => rotation / 90;

/** On-canvas size of a page, after crop, rotation and scale. */
export function pageDisplaySize(page: PdfPage, uncropped = false) {
  const crop = uncropped ? { x: 0, y: 0, width: page.width, height: page.height } : pageCrop(page);
  const swap = quarterTurns(page.rotation) % 2 === 1;
  return {
    width: (swap ? crop.height : crop.width) * page.scale,
    height: (swap ? crop.width : crop.height) * page.scale,
  };
}

/**
 * Affine transform [a, b, c, d, e, f] (canvas order) taking source coordinates (unrotated, top-left origin)
 * to unscaled display coordinates of the cropped, rotated page.
 */
export function sourceToDisplay(page: PdfPage, crop: Rect = pageCrop(page)): [number, number, number, number, number, number] {
  const { x: cx, y: cy, width: cw, height: ch } = crop;
  switch (page.rotation) {
    case 90:
      return [0, 1, -1, 0, ch + cy, -cx];
    case 180:
      return [-1, 0, 0, -1, cw + cx, ch + cy];
    case 270:
      return [0, -1, 1, 0, -cy, cw + cx];
    default:
      return [1, 0, 0, 1, -cx, -cy];
  }
}

/** Transform from a page's source coordinates to world coordinates, as currently laid out. */
export function pageWorldTransform({ page, rect, uncropped }: PageLayout): [number, number, number, number, number, number] {
  const crop = uncropped ? { x: 0, y: 0, width: page.width, height: page.height } : pageCrop(page);
  const [a, b, c, d, e, f] = sourceToDisplay(page, crop);
  const s = page.scale;
  return [a * s, b * s, c * s, d * s, e * s + rect.x, f * s + rect.y];
}

/** Rotates a rect inside a `width`×`height` space clockwise by `rotation`. */
export function rotateRect(rect: Rect, width: number, height: number, rotation: PageRotation): Rect {
  switch (rotation) {
    case 90:
      return { x: height - rect.y - rect.height, y: rect.x, width: rect.height, height: rect.width };
    case 180:
      return { x: width - rect.x - rect.width, y: height - rect.y - rect.height, width: rect.width, height: rect.height };
    case 270:
      return { x: rect.y, y: width - rect.x - rect.width, width: rect.height, height: rect.width };
    default:
      return { ...rect };
  }
}

/** Inverse of `rotateRect`: `width`×`height` is the source (unrotated) space. */
export function unrotateRect(rect: Rect, width: number, height: number, rotation: PageRotation): Rect {
  const back = ((360 - rotation) % 360) as PageRotation;
  const swap = quarterTurns(rotation) % 2 === 1;
  return rotateRect(rect, swap ? height : width, swap ? width : height, back);
}

export function layoutFrame(frame: PdfFrame, uncroppedPageId?: string | null): FrameLayout {
  const sizes = frame.pages.map((page) => pageDisplaySize(page, page.id === uncroppedPageId));
  const contentWidth = Math.max(0, ...sizes.map((s) => s.width));
  const width = contentWidth + FRAME_PADDING * 2;
  let cursor = frame.y + FRAME_PADDING;
  const pages = frame.pages.map((page, i) => {
    const size = sizes[i];
    const rect = { x: frame.x + (width - size.width) / 2, y: cursor, width: size.width, height: size.height };
    cursor += size.height + PAGE_GAP;
    return { page, rect, uncropped: page.id === uncroppedPageId };
  });
  const height = Math.max(cursor - PAGE_GAP + FRAME_PADDING - frame.y, FRAME_PADDING * 2);
  return { frame, box: { x: frame.x, y: frame.y, width, height }, pages };
}

export const rectContains = (rect: Rect, p: Point) =>
  p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height;

const withLabel = (box: Rect, zoom: number): Rect => {
  const labelHeight = LABEL_HEIGHT_PX / zoom;
  return { ...box, y: box.y - labelHeight, height: box.height + labelHeight };
};

export function hitTestFrames(layouts: FrameLayout[], point: Point, zoom: number): DocSelection {
  for (let i = layouts.length - 1; i >= 0; i--) {
    const layout = layouts[i];
    const hitPage = layout.pages.find(({ rect }) => rectContains(rect, point));
    if (hitPage) return { kind: "page", frameId: layout.frame.id, pageId: hitPage.page.id };
    if (rectContains(withLabel(layout.box, zoom), point)) return { kind: "frame", frameId: layout.frame.id };
  }
  return null;
}

/** Center of a frame's ⋮ menu handle, at the right end of its label row. */
export const frameMenuHandle = (box: Rect, zoom: number): Point => ({
  x: box.x + box.width - 10 / zoom,
  y: box.y - LABEL_HEIGHT_PX / 2 / zoom,
});

export function hitTestFrameMenu(layouts: FrameLayout[], point: Point, zoom: number): FrameLayout | null {
  for (let i = layouts.length - 1; i >= 0; i--) {
    const handle = frameMenuHandle(layouts[i].box, zoom);
    if (Math.abs(point.x - handle.x) * zoom <= 12 && Math.abs(point.y - handle.y) * zoom <= 12) return layouts[i];
  }
  return null;
}

export function hitTestFrameLabel(layouts: FrameLayout[], point: Point, zoom: number): FrameLayout | null {
  const labelHeight = LABEL_HEIGHT_PX / zoom;
  for (let i = layouts.length - 1; i >= 0; i--) {
    const { box } = layouts[i];
    if (rectContains({ x: box.x, y: box.y - labelHeight, width: box.width, height: labelHeight }, point)) return layouts[i];
  }
  return null;
}

/** Where pages dropped at `point` would land: a frame and an index inside it, or nowhere (a new frame). */
export function findInsertionTarget(
  layouts: FrameLayout[],
  point: Point,
  zoom: number
): { frameId: string; index: number; lineY: number; lineX: number; lineWidth: number } | null {
  for (let i = layouts.length - 1; i >= 0; i--) {
    const layout = layouts[i];
    if (!rectContains(withLabel(layout.box, zoom), point)) continue;
    let index = layout.pages.findIndex(({ rect }) => point.y < rect.y + rect.height / 2);
    if (index < 0) index = layout.pages.length;
    const before = layout.pages[index - 1];
    const after = layout.pages[index];
    const lineY = before && after
      ? (before.rect.y + before.rect.height + after.rect.y) / 2
      : after
        ? after.rect.y - PAGE_GAP / 2
        : before
          ? before.rect.y + before.rect.height + PAGE_GAP / 2
          : layout.box.y + FRAME_PADDING / 2;
    return {
      frameId: layout.frame.id,
      index,
      lineY,
      lineX: layout.box.x + FRAME_PADDING / 2,
      lineWidth: layout.box.width - FRAME_PADDING,
    };
  }
  return null;
}

export type HandleId = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export interface Handle {
  id: HandleId;
  x: number;
  y: number;
  /** Which edges the handle moves: -1 left/top, 1 right/bottom, 0 neither. */
  hx: -1 | 0 | 1;
  vy: -1 | 0 | 1;
}

export function rectHandles(rect: Rect): Handle[] {
  const { x, y, width: w, height: h } = rect;
  return [
    { id: "nw", x, y, hx: -1, vy: -1 },
    { id: "n", x: x + w / 2, y, hx: 0, vy: -1 },
    { id: "ne", x: x + w, y, hx: 1, vy: -1 },
    { id: "e", x: x + w, y: y + h / 2, hx: 1, vy: 0 },
    { id: "se", x: x + w, y: y + h, hx: 1, vy: 1 },
    { id: "s", x: x + w / 2, y: y + h, hx: 0, vy: 1 },
    { id: "sw", x, y: y + h, hx: -1, vy: 1 },
    { id: "w", x, y: y + h / 2, hx: -1, vy: 0 },
  ];
}

export function hitTestHandles(rect: Rect, point: Point, zoom: number): Handle | null {
  const tolerance = 7 / zoom;
  return rectHandles(rect).find((h) => Math.abs(point.x - h.x) <= tolerance && Math.abs(point.y - h.y) <= tolerance) ?? null;
}

/** The crop window of a page laid out uncropped (crop mode), in canvas coordinates. */
export function cropWindowRect(layout: PageLayout): Rect {
  const { page, rect } = layout;
  const crop = rotateRect(pageCrop(page), page.width, page.height, page.rotation);
  return {
    x: rect.x + crop.x * page.scale,
    y: rect.y + crop.y * page.scale,
    width: crop.width * page.scale,
    height: crop.height * page.scale,
  };
}

export const CURSOR_FOR_HANDLE: Record<HandleId, string> = {
  nw: "nwse-resize",
  se: "nwse-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
};

/** Top-left for the next imported frame. */
export function nextFramePosition(layouts: FrameLayout[]): Point {
  if (layouts.length === 0) return { x: 0, y: 0 };
  const right = Math.max(...layouts.map((l) => l.box.x + l.box.width));
  const top = Math.min(...layouts.map((l) => l.box.y));
  return { x: right + FRAME_GAP, y: top };
}

/** The "(+) Add page" pill under a frame, in canvas units; constant size on screen. */
export function addPageButton(box: Rect, zoom: number): Rect {
  const width = 96 / zoom;
  const height = 26 / zoom;
  return { x: box.x + (box.width - width) / 2, y: box.y + box.height + 10 / zoom, width, height };
}

export function hitTestAddPage(layouts: FrameLayout[], point: Point, zoom: number): FrameLayout | null {
  return layouts.find((l) => rectContains(addPageButton(l.box, zoom), point)) ?? null;
}

/** Size a new page gets when added after `page`: the same on-screen size, upright. */
export function nextPageSize(page: PdfPage | undefined) {
  if (!page) return { width: 595, height: 842 };
  const size = pageDisplaySize(page);
  return { width: Math.round(size.width), height: Math.round(size.height) };
}

/** Scale that makes `page` fit inside `width`×`height` points, keeping its proportions. */
export function fitScale(page: PdfPage, width: number, height: number) {
  const unscaled = pageDisplaySize({ ...page, scale: 1 });
  return Math.min(width / unscaled.width, height / unscaled.height);
}

export const PAGE_SIZES: { name: string; width: number; height: number }[] = [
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
