import {
  PDFDocument,
  PDFPage,
  concatTransformationMatrix,
  degrees,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  type PDFImage,
} from "pdf-lib";
import type { PdfEngine } from "@/lib/pdf-engine/client";
import { editsKey, hasEdits, type PageEdits } from "@/lib/pdf-engine/protocol";
import type { ImageStore } from "./images";
import { drawPageContent } from "./render";
import { TEMPLATE_DOT_COLOR, templateMarks } from "./templates";
import { isAdjusted, pageCrop, pageDisplaySize, sourceToDisplay, type PdfPage, type Rect } from "./scene";

type Box = { x: number; y: number; width: number; height: number };
type Point2 = [number, number];

/** Flattened pages are rendered at this many pixels per point (216 DPI). */
const RASTER_SCALE = 3;
const MAX_RASTER_SIDE = 6000;

export interface ExportContext {
  engine: PdfEngine;
  images: ImageStore;
  /** PNG of the annotations drawn over a page, sized to the page's display rect, or null if there are none. */
  overlayFor?: (page: PdfPage) => Promise<Blob | null>;
}

/**
 * Maps a point in a rotated page's on-screen space (top-left origin) to PDF user space,
 * given the visible box in user space and the page's /Rotate.
 */
function viewToUser(u: number, v: number, box: Box, rotation: number): Point2 {
  switch (rotation) {
    case 90:
      return [box.x + v, box.y + u];
    case 180:
      return [box.x + box.width - u, box.y + v];
    case 270:
      return [box.x + box.width - v, box.y + box.height - u];
    default:
      return [box.x + u, box.y + box.height - v];
  }
}

const normalizeAngle = (angle: number) => ((Math.round(angle / 90) * 90) % 360 + 360) % 360;

/** Draws `image` so it fills the unit square mapped through three user-space corners. */
function drawImageAt(page: PDFPage, image: PDFImage, origin: Point2, xAxisEnd: Point2, yAxisEnd: Point2) {
  const name = page.node.newXObject("Image", image.ref);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(
      xAxisEnd[0] - origin[0],
      xAxisEnd[1] - origin[1],
      yAxisEnd[0] - origin[0],
      yAxisEnd[1] - origin[1],
      origin[0],
      origin[1]
    ),
    drawObject(name),
    popGraphicsState()
  );
}

/** Draws a display-sized overlay image over a page whose visible box is `box` and rotation is `rotation`. */
function drawOverlay(page: PDFPage, image: PDFImage, box: Box, rotation: number) {
  const swap = rotation % 180 !== 0;
  const width = swap ? box.height : box.width;
  const height = swap ? box.width : box.height;
  drawImageAt(page, image, viewToUser(0, height, box, rotation), viewToUser(width, height, box, rotation), viewToUser(0, 0, box, rotation));
}

/** Rulings of a template page as PDF lines and dots, through the page's crop, rotation and scale. */
function drawTemplateVector(target: PDFPage, page: PdfPage, displayHeight: number) {
  if (page.content.type !== "blank" || !page.content.template) return;
  const [a, b, c, d, e, f] = sourceToDisplay(page);
  const toPdf = (u: number, v: number) => ({
    x: (a * u + c * v + e) * page.scale,
    y: displayHeight - (b * u + d * v + f) * page.scale,
  });
  const marks = templateMarks(page.content.template, page.width, page.height);
  for (const [x1, y1, x2, y2, color] of marks.lines) {
    target.drawLine({ start: toPdf(x1, y1), end: toPdf(x2, y2), thickness: marks.lineWidth * page.scale, color: hexColor(color) });
  }
  const dot = hexColor(TEMPLATE_DOT_COLOR);
  for (const [x, y] of marks.dots) {
    target.drawCircle({ ...toPdf(x, y), size: marks.dotRadius * page.scale, color: dot });
  }
}

function hexColor(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

async function canvasToBytes(canvas: HTMLCanvasElement, type: "image/png" | "image/jpeg") {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
  if (!blob) throw new Error("Couldn't encode page image");
  return new Uint8Array(await blob.arrayBuffer());
}

async function embedImageBytes(doc: PDFDocument, bytes: ArrayBuffer, mime: string, bitmap: ImageBitmap) {
  if (mime === "image/png") return doc.embedPng(bytes);
  if (mime === "image/jpeg" || mime === "image/jpg") return doc.embedJpg(bytes);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  return doc.embedPng(await canvasToBytes(canvas, "image/png"));
}

/** Paints a page with crop, rotation and adjustments baked in, at `pixelsPerPoint`. */
async function paintPage(page: PdfPage, ctx: ExportContext, pixelsPerPoint: number) {
  const size = pageDisplaySize(page);
  const k = Math.min(pixelsPerPoint, MAX_RASTER_SIDE / Math.max(size.width, size.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(size.width * k));
  canvas.height = Math.max(1, Math.round(size.height * k));
  const g = canvas.getContext("2d");
  if (!g) throw new Error("Canvas unavailable");

  let source: ImageBitmap | null = null;
  let owned = false;
  if (page.content.type === "pdf") {
    const scale = Math.min(k * page.scale, MAX_RASTER_SIDE / Math.max(page.width, page.height));
    source = await ctx.engine.renderOnce(page.content.sourceId, page.content.pageIndex, scale, page.edits);
    owned = true;
  } else if (page.content.type === "image") {
    source = ctx.images.get(page.content.imageId)?.bitmap ?? null;
  }
  g.save();
  g.scale(k, k);
  drawPageContent(g, page, source);
  g.restore();
  if (owned) source?.close();
  return canvas;
}

/** Builds one PDF from pages, in order. */
export async function buildPdf(pages: PdfPage[], ctx: ExportContext): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const sources = new Map<string, PDFDocument>();

  /** The source document, or for a page with object edits, a copy with those edits written into that page. */
  const loadSource = async (sourceId: string, pageIndex: number, edits?: PageEdits) => {
    const key = hasEdits(edits) ? `${sourceId}:${pageIndex}#${editsKey(edits)}` : sourceId;
    let doc = sources.get(key);
    if (!doc) {
      const bytes = hasEdits(edits) ? await ctx.engine.saveEdited(sourceId, pageIndex, edits) : ctx.engine.getSourceBytes(sourceId);
      if (!bytes) throw new Error("Original PDF is no longer available");
      doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      sources.set(key, doc);
    }
    return doc;
  };

  for (const page of pages) {
    const overlayBlob = ctx.overlayFor ? await ctx.overlayFor(page) : null;
    const overlay = overlayBlob ? await out.embedPng(await overlayBlob.arrayBuffer()) : null;

    if (page.content.type === "pdf" && !isAdjusted(page)) {
      // Keep the page vector (text stays selectable, links keep working): crop via CropBox, rotate via /Rotate.
      const src = await loadSource(page.content.sourceId, page.content.pageIndex, page.edits);
      const [copied] = await out.copyPages(src, [page.content.pageIndex]);
      out.addPage(copied);

      const visible = copied.getCropBox();
      const baseRotation = normalizeAngle(copied.getRotation().angle);
      const crop = pageCrop(page);
      const [x1, y1] = viewToUser(crop.x, crop.y, visible, baseRotation);
      const [x2, y2] = viewToUser(crop.x + crop.width, crop.y + crop.height, visible, baseRotation);
      const s = page.scale;
      const box = {
        x: Math.min(x1, x2) * s,
        y: Math.min(y1, y2) * s,
        width: Math.abs(x2 - x1) * s,
        height: Math.abs(y2 - y1) * s,
      };
      if (s !== 1) {
        const media = copied.getMediaBox();
        copied.scaleContent(s, s);
        copied.scaleAnnotations(s, s);
        copied.setMediaBox(media.x * s, media.y * s, media.width * s, media.height * s);
      }
      copied.setCropBox(box.x, box.y, box.width, box.height);
      copied.setTrimBox(box.x, box.y, box.width, box.height);
      copied.setBleedBox(box.x, box.y, box.width, box.height);
      const rotation = normalizeAngle(baseRotation + page.rotation);
      copied.setRotation(degrees(rotation));
      if (overlay) drawOverlay(copied, overlay, box, rotation);
      continue;
    }

    const size = pageDisplaySize(page);
    const target = out.addPage([size.width, size.height]);
    const full: Rect = { x: 0, y: 0, width: size.width, height: size.height };

    if (isAdjusted(page) && page.content.type !== "blank") {
      const jpeg = await out.embedJpg(await canvasToBytes(await paintPage(page, ctx, RASTER_SCALE), "image/jpeg"));
      target.drawImage(jpeg, full);
    } else if (page.content.type === "image") {
      const stored = ctx.images.get(page.content.imageId);
      if (stored) {
        const image = await embedImageBytes(out, stored.bytes, stored.mime, stored.bitmap);
        const [a, b, c, d, e, f] = sourceToDisplay(page);
        const toPdf = (u: number, v: number): Point2 => {
          const dx = (a * u + c * v + e) * page.scale;
          const dy = (b * u + d * v + f) * page.scale;
          return [dx, size.height - dy];
        };
        drawImageAt(target, image, toPdf(0, page.height), toPdf(page.width, page.height), toPdf(0, 0));
      }
    } else if (page.content.type === "blank" && page.content.template) {
      drawTemplateVector(target, page, size.height);
    }
    if (overlay) target.drawImage(overlay, full);
  }

  return out.save();
}

/** Renders a page with its edits and annotations to a PNG at `pixelsPerPoint`. */
export async function renderPagePng(page: PdfPage, ctx: ExportContext, pixelsPerPoint: number): Promise<Blob> {
  const canvas = await paintPage(page, ctx, pixelsPerPoint);
  const g = canvas.getContext("2d");
  if (!g) throw new Error("Canvas unavailable");
  const overlay = ctx.overlayFor ? await ctx.overlayFor(page) : null;
  if (overlay) {
    const bitmap = await createImageBitmap(overlay);
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Couldn't encode page image");
  return blob;
}

export function safeFileName(name: string) {
  return name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "document";
}
