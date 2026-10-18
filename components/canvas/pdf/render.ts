import { MIN_RENDER_SCALE, pickRenderScale, type PdfEngine } from "@/lib/pdf-engine/client";
import { LABEL_HEIGHT_PX, type DocSelection, type FrameLayout, type Rect } from "./scene";

const SELECTION_COLOR = "#0d99ff";

interface DrawOptions {
  engine: PdfEngine | null;
  zoom: number;
  dpr: number;
  viewport: Rect;
  selection: DocSelection;
  labelFont: string;
}

export interface RenderJob {
  sourceId: string;
  pageIndex: number;
  scale: number;
}

const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** Draws frames and their pages; returns the page renders the current view still needs, highest priority first. */
export function drawFrames(ctx: CanvasRenderingContext2D, layouts: FrameLayout[], options: DrawOptions): RenderJob[] {
  const { engine, zoom, dpr, viewport, selection, labelFont } = options;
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

  for (const layout of layouts) {
    const { frame, box } = layout;
    const frameSelected = selection?.frameId === frame.id;

    if (intersects({ ...box, y: box.y - LABEL_HEIGHT_PX * px, height: box.height + LABEL_HEIGHT_PX * px }, viewport)) {
      ctx.save();
      ctx.font = `${20 * px}px ${labelFont}`;
      ctx.fillStyle = frameSelected ? SELECTION_COLOR : "#e3e3e8";
      ctx.textBaseline = "bottom";
      ctx.fillText(frame.name, box.x + 4 * px, box.y - 8 * px, Math.max(box.width - 8 * px, 40 * px));

      ctx.beginPath();
      ctx.roundRect(box.x, box.y, box.width, box.height, 14);
      ctx.lineWidth = (frameSelected && selection?.kind === "frame" ? 2 : 1.25) * px;
      ctx.strokeStyle = frameSelected && selection?.kind === "frame" ? SELECTION_COLOR : "rgba(255, 255, 255, 0.55)";
      ctx.stroke();
      ctx.restore();
    }

    for (const { page, rect } of layout.pages) {
      if (!intersects(rect, near)) continue;
      const d = Math.hypot(rect.x + rect.width / 2 - centerX, rect.y + rect.height / 2 - centerY);
      const visible = intersects(rect, viewport);
      const scale = pickRenderScale(page, screenScale);

      if (engine && !engine.hasBitmap(page.sourceId, page.pageIndex, MIN_RENDER_SCALE)) {
        (visible ? visibleThumbs : nearbyThumbs).push({ sourceId: page.sourceId, pageIndex: page.pageIndex, scale: MIN_RENDER_SCALE, d });
      }
      if (!visible) continue;
      if (engine && scale !== MIN_RENDER_SCALE && !engine.hasBitmap(page.sourceId, page.pageIndex, scale)) {
        visibleSharp.push({ sourceId: page.sourceId, pageIndex: page.pageIndex, scale, d });
      }

      // Canvas shadows are specified in screen pixels; they ignore the current transform.
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      ctx.restore();

      const bitmap = engine?.getBitmap(page.sourceId, page.pageIndex, scale);
      if (bitmap) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bitmap, rect.x, rect.y, rect.width, rect.height);
      } else {
        ctx.fillStyle = "#ececec";
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      }

      if (selection?.kind === "page" && selection.pageId === page.id) {
        ctx.save();
        ctx.lineWidth = 2 * px;
        ctx.strokeStyle = SELECTION_COLOR;
        ctx.strokeRect(rect.x - 1 * px, rect.y - 1 * px, rect.width + 2 * px, rect.height + 2 * px);
        ctx.restore();
      }
    }
  }

  const byDistance = (a: { d: number }, b: { d: number }) => a.d - b.d;
  return [...visibleThumbs.sort(byDistance), ...visibleSharp.sort(byDistance), ...nearbyThumbs.sort(byDistance)];
}

export function drawDropSlot(ctx: CanvasRenderingContext2D, rect: Rect, zoom: number, labelFont: string, active: boolean) {
  const px = 1 / zoom;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 12 * px);
  if (active) {
    ctx.fillStyle = "rgba(168, 165, 255, 0.08)";
    ctx.fill();
  }
  ctx.setLineDash([6 * px, 6 * px]);
  ctx.lineWidth = 1.25 * px;
  ctx.strokeStyle = active ? "#a8a5ff" : "rgba(255, 255, 255, 0.5)";
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.fillStyle = active ? "#a8a5ff" : "#d8d8de";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const size = rect.width / 10;
  ctx.font = `${size}px ${labelFont}`;
  ctx.fillText("Drag and drop here", rect.x + rect.width / 2, rect.y + rect.height / 2 - size * 0.5);
  ctx.font = `${size * 0.7}px ${labelFont}`;
  ctx.fillStyle = "rgba(216, 216, 222, 0.6)";
  ctx.fillText("or click to open PDFs", rect.x + rect.width / 2, rect.y + rect.height / 2 + size * 0.9);
  ctx.restore();
}
