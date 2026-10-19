import { MIN_RENDER_SCALE, pickRenderScale, type PdfEngine } from "@/lib/pdf-engine/client";
import type { PageEdits } from "@/lib/pdf-engine/protocol";
import type { ImageStore } from "./images";
import { drawTemplate } from "./templates";
import {
  LABEL_HEIGHT_PX,
  addPageButton,
  cropWindowRect,
  frameMenuHandle,
  isAdjusted,
  pageCrop,
  rectHandles,
  sourceToDisplay,
  type DocSelection,
  type FrameLayout,
  type PdfPage,
  type Rect,
} from "./scene";

export const SELECTION_COLOR = "#0d99ff";

/** Colors of the canvas chrome (frame labels, outlines, add-page pill) for each editor theme. */
const CHROME = {
  dark: { label: "#e3e3e8", handle: "#8f8f9a", frame: "rgba(255, 255, 255, 0.55)", pillFill: "rgba(255, 255, 255, 0.06)", pillStroke: "rgba(255, 255, 255, 0.22)", pillText: "#b4b4bd", pageShadow: "rgba(0, 0, 0, 0.35)" },
  light: { label: "#1b1b1f", handle: "#6b6b75", frame: "rgba(0, 0, 0, 0.35)", pillFill: "rgba(0, 0, 0, 0.03)", pillStroke: "rgba(0, 0, 0, 0.25)", pillText: "#55555f", pageShadow: "rgba(0, 0, 0, 0.18)" },
};
type Chrome = (typeof CHROME)["dark"];

interface DrawOptions {
  theme?: "light" | "dark";
  engine: PdfEngine | null;
  images: ImageStore | null;
  zoom: number;
  dpr: number;
  viewport: Rect;
  selection: DocSelection;
  labelFont: string;
  /** Frame whose label is being edited in place; its canvas label is hidden. */
  editingFrameId?: string | null;
  /** Page being dragged; drawn faded in place. */
  draggingPageId?: string | null;
  dropFrameId?: string | null;
  /** Frame whose "(+) Add page" pill is under the pointer. */
  hoverAddPageFrameId?: string | null;
}

export interface RenderJob {
  sourceId: string;
  pageIndex: number;
  scale: number;
  edits?: PageEdits;
}

const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

export function adjustmentFilter(page: PdfPage) {
  if (!page.adjust) return "none";
  const { exposure, contrast, saturation } = page.adjust;
  const parts: string[] = [];
  if (exposure) parts.push(`brightness(${1 + exposure / 100})`);
  if (contrast) parts.push(`contrast(${1 + contrast / 100})`);
  if (saturation) parts.push(`saturate(${1 + saturation / 100})`);
  return parts.length ? parts.join(" ") : "none";
}

function drawColorCast(ctx: CanvasRenderingContext2D, page: PdfPage, width: number, height: number) {
  if (!page.adjust) return;
  const casts: [number, string, string][] = [
    [page.adjust.temperature, "#ff9a2e", "#2e8bff"],
    [page.adjust.tint, "#ff2ed1", "#2eff6a"],
  ];
  for (const [amount, positive, negative] of casts) {
    if (!amount) continue;
    ctx.save();
    ctx.globalCompositeOperation = "soft-light";
    ctx.globalAlpha = (Math.abs(amount) / 100) * 0.7;
    ctx.fillStyle = amount > 0 ? positive : negative;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

/**
 * Draws a page's content with its origin at the page's top-left, in canvas units.
 * `source` is the rendered PDF page or the image; `null` draws a loading placeholder (or white for blank pages).
 */
export function drawPageContent(
  ctx: CanvasRenderingContext2D,
  page: PdfPage,
  source: CanvasImageSource | null,
  uncropped = false
) {
  const crop = uncropped ? { x: 0, y: 0, width: page.width, height: page.height } : pageCrop(page);
  const swap = page.rotation % 180 !== 0;
  const width = swap ? crop.height : crop.width;
  const height = swap ? crop.width : crop.height;

  ctx.save();
  ctx.scale(page.scale, page.scale);
  ctx.fillStyle = page.content.type === "blank" || source ? "#ffffff" : "#ececec";
  ctx.fillRect(0, 0, width, height);
  if (page.content.type === "blank" && page.content.template) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();
    ctx.transform(...sourceToDisplay(page, crop));
    drawTemplate(ctx, page.content.template, page.width, page.height);
    ctx.restore();
  }
  if (source) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();
    ctx.transform(...sourceToDisplay(page, crop));
    ctx.filter = adjustmentFilter(page);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, page.width, page.height);
    ctx.restore();
    if (isAdjusted(page)) drawColorCast(ctx, page, width, height);
  }
  ctx.restore();
}

/** Figma-style selection: a solid outline with eight white square handles, constant size on screen. */
export function drawSelectionBox(ctx: CanvasRenderingContext2D, rect: Rect, zoom: number) {
  const px = 1 / zoom;
  ctx.save();
  ctx.lineWidth = 1.5 * px;
  ctx.strokeStyle = SELECTION_COLOR;
  ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
  ctx.restore();
  drawHandles(ctx, rect, px);
}

function drawHandles(ctx: CanvasRenderingContext2D, rect: Rect, px: number) {
  const size = 7 * px;
  ctx.save();
  ctx.lineWidth = 1 * px;
  ctx.strokeStyle = SELECTION_COLOR;
  ctx.fillStyle = "#ffffff";
  for (const handle of rectHandles(rect)) {
    ctx.fillRect(handle.x - size / 2, handle.y - size / 2, size, size);
    ctx.strokeRect(handle.x - size / 2, handle.y - size / 2, size, size);
  }
  ctx.restore();
}

function drawCropOverlay(ctx: CanvasRenderingContext2D, full: Rect, window: Rect, px: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(full.x, full.y, full.width, full.height);
  ctx.rect(window.x, window.y, window.width, window.height);
  ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
  ctx.fill("evenodd");

  ctx.lineWidth = 1 * px;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
  ctx.strokeRect(window.x, window.y, window.width, window.height);
  // Rule-of-thirds guides.
  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.beginPath();
  for (const t of [1 / 3, 2 / 3]) {
    ctx.moveTo(window.x + window.width * t, window.y);
    ctx.lineTo(window.x + window.width * t, window.y + window.height);
    ctx.moveTo(window.x, window.y + window.height * t);
    ctx.lineTo(window.x + window.width, window.y + window.height * t);
  }
  ctx.stroke();

  // Figma-style crop corners and edge bars.
  const len = Math.min(16 * px, window.width / 3, window.height / 3);
  const thick = 3 * px;
  ctx.fillStyle = "#ffffff";
  const { x, y, width: w, height: h } = window;
  const bars: [number, number, number, number][] = [
    [x - thick, y - thick, len + thick, thick], [x - thick, y - thick, thick, len + thick],
    [x + w - len, y - thick, len + thick, thick], [x + w, y - thick, thick, len + thick],
    [x - thick, y + h, len + thick, thick], [x - thick, y + h - len, thick, len + thick],
    [x + w - len, y + h, len + thick, thick], [x + w, y + h - len, thick, len + thick],
    [x + w / 2 - len / 2, y - thick, len, thick], [x + w / 2 - len / 2, y + h, len, thick],
    [x - thick, y + h / 2 - len / 2, thick, len], [x + w, y + h / 2 - len / 2, thick, len],
  ];
  for (const bar of bars) ctx.fillRect(...bar);
  ctx.restore();
}

/** Draws frames and their pages; returns the page renders the current view still needs, highest priority first. */
export function drawFrames(ctx: CanvasRenderingContext2D, layouts: FrameLayout[], options: DrawOptions): RenderJob[] {
  const { engine, images, zoom, dpr, viewport, selection, labelFont, editingFrameId, draggingPageId, dropFrameId, hoverAddPageFrameId } =
    options;
  const chrome = CHROME[options.theme ?? "dark"];
  const px = 1 / zoom;
  const screenScale = zoom * dpr;
  const near: Rect = {
    x: viewport.x - viewport.width,
    y: viewport.y - viewport.height,
    width: viewport.width * 3,
    height: viewport.height * 3,
  };
  const centerX = viewport.x + viewport.width / 2;
  const centerY = viewport.y + viewport.height / 2;

  const visibleThumbs: (RenderJob & { d: number })[] = [];
  const visibleSharp: (RenderJob & { d: number })[] = [];
  const nearbyThumbs: (RenderJob & { d: number })[] = [];
  let overlay: (() => void) | null = null;

  for (const layout of layouts) {
    const { frame, box } = layout;
    const frameSelected = selection?.frameId === frame.id;
    const highlighted = (frameSelected && selection?.kind === "frame") || dropFrameId === frame.id;

    if (intersects({ ...box, y: box.y - LABEL_HEIGHT_PX * px, height: box.height + LABEL_HEIGHT_PX * px }, viewport)) {
      ctx.save();
      if (editingFrameId !== frame.id) {
        ctx.font = `${20 * px}px ${labelFont}`;
        ctx.fillStyle = frameSelected ? SELECTION_COLOR : chrome.label;
        ctx.textBaseline = "bottom";
        ctx.fillText(frame.name, box.x + 4 * px, box.y - 8 * px, Math.max(box.width - 32 * px, 40 * px));
      }
      const handle = frameMenuHandle(box, zoom);
      ctx.fillStyle = frameSelected ? SELECTION_COLOR : chrome.handle;
      for (const dy of [-5, 0, 5]) {
        ctx.beginPath();
        ctx.arc(handle.x, handle.y + dy * px, 1.6 * px, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.roundRect(box.x, box.y, box.width, box.height, 14);
      if (dropFrameId === frame.id) {
        ctx.fillStyle = "rgba(13, 153, 255, 0.06)";
        ctx.fill();
      }
      ctx.lineWidth = (highlighted ? 2 : 1.25) * px;
      ctx.strokeStyle = highlighted ? SELECTION_COLOR : chrome.frame;
      ctx.stroke();
      ctx.restore();
    }

    const pill = addPageButton(box, zoom);
    if (intersects(pill, viewport)) drawAddPagePill(ctx, pill, px, hoverAddPageFrameId === frame.id, chrome);

    for (const pageLayout of layout.pages) {
      const { page, rect, uncropped } = pageLayout;
      if (!intersects(rect, near)) continue;
      const d = Math.hypot(rect.x + rect.width / 2 - centerX, rect.y + rect.height / 2 - centerY);
      const visible = intersects(rect, viewport);

      let source: CanvasImageSource | null = null;
      if (page.content.type === "pdf") {
        const { sourceId, pageIndex } = page.content;
        const { edits } = page;
        const scale = pickRenderScale(page, screenScale * page.scale);
        if (engine && !engine.hasBitmap(sourceId, pageIndex, MIN_RENDER_SCALE, edits)) {
          (visible ? visibleThumbs : nearbyThumbs).push({ sourceId, pageIndex, scale: MIN_RENDER_SCALE, edits, d });
        }
        if (visible && engine && scale !== MIN_RENDER_SCALE && !engine.hasBitmap(sourceId, pageIndex, scale, edits)) {
          visibleSharp.push({ sourceId, pageIndex, scale, edits, d });
        }
        source = visible ? engine?.getBitmap(sourceId, pageIndex, scale, edits) ?? null : null;
      } else if (page.content.type === "image") {
        source = images?.get(page.content.imageId)?.bitmap ?? null;
      }
      if (!visible) continue;

      // Canvas shadows are specified in screen pixels; they ignore the current transform.
      ctx.save();
      if (page.id === draggingPageId) ctx.globalAlpha = 0.3;
      ctx.shadowColor = chrome.pageShadow;
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      ctx.shadowColor = "transparent";
      ctx.translate(rect.x, rect.y);
      drawPageContent(ctx, page, source, uncropped);
      ctx.restore();

      const outline = () => {
        ctx.save();
        ctx.lineWidth = 1.5 * px;
        ctx.strokeStyle = SELECTION_COLOR;
        ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
        ctx.restore();
      };
      const primary = selection?.kind === "page" && selection.pageId === page.id;
      const multiSelected = selection?.kind === "page" && (selection.more?.length ?? 0) > 0;
      if (uncropped) {
        overlay = () => drawCropOverlay(ctx, rect, cropWindowRect(pageLayout), px);
      } else if (page.id === draggingPageId) {
        // The dragged page is drawn as a ghost by the caller.
      } else if (primary && !multiSelected) {
        overlay = () => {
          outline();
          drawHandles(ctx, rect, px);
        };
      } else if (primary || (multiSelected && selection.more?.includes(page.id))) {
        outline();
      }
    }
  }
  (overlay as (() => void) | null)?.();

  const byDistance = (a: { d: number }, b: { d: number }) => a.d - b.d;
  return [...visibleThumbs.sort(byDistance), ...visibleSharp.sort(byDistance), ...nearbyThumbs.sort(byDistance)];
}

function drawAddPagePill(ctx: CanvasRenderingContext2D, rect: Rect, px: number, hover: boolean, chrome: Chrome) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.width, rect.height, rect.height / 2);
  ctx.fillStyle = hover ? SELECTION_COLOR : chrome.pillFill;
  ctx.fill();
  ctx.lineWidth = 1 * px;
  ctx.strokeStyle = hover ? SELECTION_COLOR : chrome.pillStroke;
  ctx.setLineDash(hover ? [] : [4 * px, 3 * px]);
  ctx.stroke();
  ctx.fillStyle = hover ? "#ffffff" : chrome.pillText;
  ctx.font = `500 ${12 * px}px Inter, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("+  Add page", rect.x + rect.width / 2, rect.y + rect.height / 2 + 0.5 * px);
  ctx.restore();
}

export function drawInsertionLine(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, zoom: number) {
  const px = 1 / zoom;
  ctx.save();
  ctx.fillStyle = SELECTION_COLOR;
  ctx.fillRect(x, y - 1.5 * px, width, 3 * px);
  ctx.beginPath();
  ctx.arc(x, y, 4 * px, 0, Math.PI * 2);
  ctx.arc(x + width, y, 4 * px, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Label shown while dragging something over the canvas: where it will land. */
export function drawDropHint(ctx: CanvasRenderingContext2D, point: { x: number; y: number }, text: string, zoom: number) {
  const px = 1 / zoom;
  ctx.save();
  ctx.font = `500 ${12 * px}px Inter, system-ui, sans-serif`;
  const width = ctx.measureText(text).width + 16 * px;
  const x = point.x + 14 * px;
  const y = point.y + 14 * px;
  ctx.fillStyle = SELECTION_COLOR;
  ctx.beginPath();
  ctx.roundRect(x, y, width, 22 * px, 5 * px);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + 8 * px, y + 11 * px);
  ctx.restore();
}
