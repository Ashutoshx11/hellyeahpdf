import fontkit from "@pdf-lib/fontkit";
import {
  LineCapStyle,
  LineJoinStyle,
  PDFDocument,
  PDFPage,
  StandardFonts,
  TextRenderingMode,
  appendBezierCurve,
  beginText,
  closePath,
  concatTransformationMatrix,
  drawObject,
  endText,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setDashPattern,
  setFillingRgbColor,
  setFontAndSize,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingRgbColor,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  stroke,
  type PDFFont,
  type PDFImage,
  type PDFOperator,
  type PDFRef,
} from "pdf-lib";
import rough from "roughjs";
import type { Drawable } from "roughjs/bin/core";
import { getBoundingBox } from "../elements";
import { LINE_HEIGHT } from "../fonts";
import { NOTE_COLORS, noteShape, noteText } from "../notes";
import { arrowheadBarbs, getCornerRadius, getStrokeLineDash, renderElement, roughOptions, roundedRectPath } from "../renderer";
import type { CanvasElement, FreedrawElement, Point, TextElement } from "../types";
import type { ImageStore } from "./images";
import type { Rect } from "./scene";

export type Affine = [number, number, number, number, number, number];

/** Annotations over one page, in world coordinates, and the page's rect in the world. */
export interface PageAnnotations {
  elements: CanvasElement[];
  rect: Rect;
}

export interface VectorContext {
  images: ImageStore;
  /** Bytes of an uploaded font by its CSS family, if the document has them. */
  fontBytes?: (family: string) => ArrayBuffer | undefined;
}

/** Text drawn as an image (fonts without embeddable bytes) is rendered at this many pixels per point. */
const TEXT_RASTER_SCALE = 4;
const MAX_TEXT_RASTER_SIDE = 4096;
/** Bézier handle length for a quarter circle. */
const KAPPA = 0.5522847498;

type Rgb = [number, number, number];

function parseColor(color: string | undefined): { rgb: Rgb; alpha: number } | null {
  if (!color || color === "transparent") return null;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color.trim());
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
    return { rgb: [n(0), n(2), n(4)], alpha: h.length === 8 ? n(6) : 1 };
  }
  const fn = /^rgba?\(([^)]+)\)$/i.exec(color.trim());
  if (fn) {
    const [r, g, b, a] = fn[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { rgb: [r / 255, g / 255, b / 255], alpha: Number.isFinite(a) ? a : 1 };
  }
  return null;
}

const isTrueTypeOrOpenType = (bytes: ArrayBuffer) => {
  if (bytes.byteLength < 4) return false;
  const tag = new DataView(bytes).getUint32(0);
  return tag === 0x00010000 || tag === 0x74727565 /* true */ || tag === 0x4f54544f /* OTTO */;
};

async function canvasPng(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Couldn't encode image");
  return new Uint8Array(await blob.arrayBuffer());
}

export async function embedImageBytes(doc: PDFDocument, bytes: ArrayBuffer, mime: string, bitmap: ImageBitmap) {
  if (mime === "image/png") return doc.embedPng(bytes);
  if (mime === "image/jpeg" || mime === "image/jpg") return doc.embedJpg(bytes);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  return doc.embedPng(await canvasPng(canvas));
}

const measureCanvas = typeof document !== "undefined" ? document.createElement("canvas") : null;

/** Width of each line and the distance from the em-box top to the baseline, as the canvas lays the text out. */
function measureLines(el: TextElement) {
  const g = measureCanvas?.getContext("2d");
  const lines = el.text.split("\n");
  if (!g) return { lines, widths: lines.map((l) => l.length * el.fontSize * 0.6), ascent: el.fontSize * 0.8 };
  g.font = `${el.fontSize}px ${el.fontFamily}`;
  g.textBaseline = "alphabetic";
  const widths = lines.map((line) => g.measureText(line).width);
  const ascent = g.measureText(el.text || "M").emHeightAscent || el.fontSize * 0.8;
  return { lines, widths, ascent };
}

/**
 * Writes annotations into a PDF page as vector paths, text and images.
 * `displayToUser` maps the page's display space (points, top-left origin, as on the canvas) to the page's user space.
 */
export class VectorWriter {
  private fonts = new Map<string, Promise<PDFFont | null>>();
  private images = new Map<string, Promise<PDFImage | null>>();
  private states = new Map<string, PDFRef>();

  constructor(
    private doc: PDFDocument,
    private ctx: VectorContext
  ) {
    doc.registerFontkit(fontkit);
  }

  async draw(page: PDFPage, annotations: PageAnnotations, displayToUser: Affine) {
    const { elements, rect } = annotations;
    const [a, b, c, d, e, f] = displayToUser;
    const ops: PDFOperator[] = [
      pushGraphicsState(),
      concatTransformationMatrix(a, b, c, d, e, f),
      concatTransformationMatrix(1, 0, 0, 1, -rect.x, -rect.y),
    ];
    for (const el of elements) {
      if (el.isDeleted) continue;
      ops.push(pushGraphicsState(), ...(await this.element(page, el)), popGraphicsState());
    }
    ops.push(popGraphicsState());
    page.pushOperators(...ops);
  }

  private graphicsState(page: PDFPage, opacity: number, multiply: boolean): PDFOperator[] {
    if (opacity >= 1 && !multiply) return [];
    const key = `${opacity.toFixed(3)}|${multiply}`;
    let ref = this.states.get(key);
    if (!ref) {
      ref = this.doc.context.register(this.doc.context.obj({ Type: "ExtGState", CA: opacity, ca: opacity, ...(multiply ? { BM: "Multiply" } : {}) }));
      this.states.set(key, ref);
    }
    return [setGraphicsState(page.node.newExtGState("GS", ref))];
  }

  private async element(page: PDFPage, el: CanvasElement): Promise<PDFOperator[]> {
    const ops: PDFOperator[] = [];
    if (el.angle) {
      const box = getBoundingBox(el);
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const cos = Math.cos(el.angle);
      const sin = Math.sin(el.angle);
      ops.push(concatTransformationMatrix(cos, sin, -sin, cos, cx - cx * cos + cy * sin, cy - cx * sin - cy * cos));
    }
    ops.push(...this.graphicsState(page, el.opacity, el.type === "freedraw" && !!el.highlighter));

    switch (el.type) {
      case "rectangle":
      case "ellipse":
      case "line":
      case "arrow":
        ops.push(...this.shape(el));
        break;
      case "freedraw":
        ops.push(...freedraw(el));
        break;
      case "text":
        ops.push(...(await this.text(page, el)));
        break;
      case "image": {
        const image = await this.image(el.imageId);
        if (image) {
          const name = page.node.newXObject("Image", image.ref);
          ops.push(concatTransformationMatrix(el.width, 0, 0, -el.height, el.x, el.y + el.height), drawObject(name));
        }
        break;
      }
    }
    return ops;
  }

  private shape(el: CanvasElement): PDFOperator[] {
    const options = roughOptions(el);
    const strokeColor = parseColor(options.stroke);
    const fillColor = parseColor(options.fill);
    const strokeStyle = (round: boolean): PDFOperator[] => [
      setLineWidth(options.strokeWidth),
      setDashPattern(options.strokeLineDash, 0),
      ...(round ? [setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round)] : []),
      ...(strokeColor ? [setStrokingRgbColor(...strokeColor.rgb)] : []),
    ];

    if (options.roughness === 0) {
      const ops: PDFOperator[] = [];
      if (el.type === "rectangle" || el.type === "ellipse") {
        const path = el.type === "rectangle" ? rectPath(el.x, el.y, el.width, el.height, getCornerRadius(el)) : ellipsePath(el.x, el.y, el.width, el.height);
        if (fillColor) ops.push(setFillingRgbColor(...fillColor.rgb), ...path, fill());
        if (strokeColor) ops.push(...strokeStyle(false), ...path, stroke());
        return ops;
      }
      if ((el.type === "line" || el.type === "arrow") && strokeColor && el.points.length >= 2) {
        ops.push(...strokeStyle(true), ...polyline(el.points.map((p) => ({ x: el.x + p.x, y: el.y + p.y }))), stroke());
        const head = el.type === "arrow" ? arrowheadBarbs(el) : null;
        if (head) ops.push(...polyline([head.barbs[0], head.tip, head.barbs[1]]), stroke());
      }
      return ops;
    }

    const generator = rough.generator();
    const drawables: Drawable[] = [];
    if (el.type === "rectangle") {
      const r = getCornerRadius(el);
      drawables.push(r > 0 ? generator.path(roundedRectPath(el.x, el.y, el.width, el.height, r), options) : generator.rectangle(el.x, el.y, el.width, el.height, options));
    } else if (el.type === "ellipse") {
      drawables.push(generator.ellipse(el.x + el.width / 2, el.y + el.height / 2, Math.abs(el.width), Math.abs(el.height), options));
    } else if (el.type === "line" || el.type === "arrow") {
      for (let i = 0; i < el.points.length - 1; i++) {
        const p = el.points[i];
        const q = el.points[i + 1];
        drawables.push(generator.line(el.x + p.x, el.y + p.y, el.x + q.x, el.y + q.y, { ...options, seed: options.seed + i }));
      }
      const head = el.type === "arrow" ? arrowheadBarbs(el) : null;
      if (head) {
        head.barbs.forEach((barb, i) => drawables.push(generator.line(head.tip.x, head.tip.y, barb.x, barb.y, { ...options, seed: options.seed + 100 + i })));
      }
    }

    const ops: PDFOperator[] = [];
    for (const drawable of drawables) {
      for (const set of drawable.sets) {
        const path: PDFOperator[] = [];
        for (const op of set.ops) {
          const v = op.data;
          if (op.op === "move") path.push(moveTo(v[0], v[1]));
          else if (op.op === "lineTo") path.push(lineTo(v[0], v[1]));
          else path.push(appendBezierCurve(v[0], v[1], v[2], v[3], v[4], v[5]));
        }
        if (set.type === "fillPath") {
          if (fillColor) ops.push(setFillingRgbColor(...fillColor.rgb), ...path, fill());
        } else if (set.type === "fillSketch") {
          if (fillColor) ops.push(setLineWidth(options.strokeWidth), setDashPattern([], 0), setStrokingRgbColor(...fillColor.rgb), ...path, stroke());
        } else if (strokeColor) {
          ops.push(...strokeStyle(el.type === "line" || el.type === "arrow"), ...path, stroke());
        }
      }
    }
    return ops;
  }

  private notePaper(page: PDFPage, note: TextElement): PDFOperator[] {
    const { outline, fold } = noteShape(note);
    const paper = parseColor(note.fillColor) ?? parseColor(NOTE_COLORS[0]);
    if (!paper) return [];
    return [
      setFillingRgbColor(...paper.rgb),
      ...polyline(outline),
      closePath(),
      fill(),
      pushGraphicsState(),
      ...this.graphicsState(page, 0.12 * note.opacity, false),
      setFillingRgbColor(0, 0, 0),
      ...polyline(fold),
      closePath(),
      fill(),
      popGraphicsState(),
    ];
  }

  private async text(page: PDFPage, el: TextElement): Promise<PDFOperator[]> {
    if (el.note) return [...this.notePaper(page, el), ...(await this.text(page, noteText(el)))];
    const color = parseColor(el.strokeColor);
    if (!el.text.trim() || !color) return [];
    const { lines, widths, ascent } = measureLines(el);
    const lineX = (i: number) => (el.textAlign === "center" ? el.x + (el.width - widths[i]) / 2 : el.textAlign === "right" ? el.x + el.width - widths[i] : el.x);
    const baseline = (i: number) => el.y + ascent + i * el.fontSize * LINE_HEIGHT;

    const bytes = this.ctx.fontBytes?.(el.fontFamily);
    const embedded = bytes && isTrueTypeOrOpenType(bytes) ? await this.font(el.fontFamily, bytes) : null;
    const ops: PDFOperator[] = [];
    let font = embedded;
    let mode = TextRenderingMode.Fill;

    if (!font) {
      // No embeddable font bytes (system and web fonts): draw the exact canvas rendering, with invisible text on top for selection and search.
      const pad = el.fontSize * 0.35;
      const box = { x: el.x - pad, y: el.y - pad, width: Math.max(...widths, el.width) + pad * 2, height: el.height + pad * 2 };
      const k = Math.min(TEXT_RASTER_SCALE, MAX_TEXT_RASTER_SIDE / Math.max(box.width, box.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(box.width * k));
      canvas.height = Math.max(1, Math.ceil(box.height * k));
      const g = canvas.getContext("2d");
      if (g) {
        g.scale(k, k);
        g.translate(-box.x, -box.y);
        renderElement(g, { ...el, angle: 0, opacity: 1, shadow: false }, false);
        const image = await this.doc.embedPng(await canvasPng(canvas));
        const name = page.node.newXObject("Image", image.ref);
        ops.push(
          pushGraphicsState(),
          concatTransformationMatrix(canvas.width / k, 0, 0, -canvas.height / k, box.x, box.y + canvas.height / k),
          drawObject(name),
          popGraphicsState()
        );
      }
      font = await this.font(StandardFonts.Helvetica, null);
      mode = TextRenderingMode.Invisible;
    }
    if (!font) return ops;

    const supported = new Set(font.getCharacterSet());
    const name = page.node.newFontDictionary("F", font.ref);
    ops.push(beginText(), setTextRenderingMode(mode), setFillingRgbColor(...color.rgb));
    lines.forEach((raw, i) => {
      const line = embedded ? raw : [...raw].filter((ch) => supported.has(ch.codePointAt(0) ?? 0)).join("");
      if (!line.trim()) return;
      const pdfWidth = font.widthOfTextAtSize(line, el.fontSize);
      const squeeze = pdfWidth > 0 ? (widths[i] / pdfWidth) * 100 : 100;
      ops.push(
        setFontAndSize(name, el.fontSize),
        setCharacterSqueeze(embedded && Math.abs(squeeze - 100) < 0.5 ? 100 : Math.max(10, Math.min(1000, squeeze))),
        setTextMatrix(1, 0, 0, -1, lineX(i), baseline(i)),
        showText(font.encodeText(line))
      );
    });
    ops.push(endText());
    return ops;
  }

  private font(key: string, bytes: ArrayBuffer | null) {
    let font = this.fonts.get(key);
    if (!font) {
      font = (bytes ? this.doc.embedFont(bytes, { subset: true }) : this.doc.embedFont(key as StandardFonts)).catch(() => null);
      this.fonts.set(key, font);
    }
    return font;
  }

  private image(imageId: string) {
    let image = this.images.get(imageId);
    if (!image) {
      const stored = this.ctx.images.get(imageId);
      image = stored ? embedImageBytes(this.doc, stored.bytes, stored.mime, stored.bitmap).catch(() => null) : Promise.resolve(null);
      this.images.set(imageId, image);
    }
    return image;
  }
}

function polyline(points: Point[]): PDFOperator[] {
  return points.map((p, i) => (i === 0 ? moveTo(p.x, p.y) : lineTo(p.x, p.y)));
}

function rectPath(x: number, y: number, w: number, h: number, r: number): PDFOperator[] {
  if (r <= 0) return [moveTo(x, y), lineTo(x + w, y), lineTo(x + w, y + h), lineTo(x, y + h), closePath()];
  const k = r * KAPPA;
  return [
    moveTo(x + r, y),
    lineTo(x + w - r, y),
    appendBezierCurve(x + w - r + k, y, x + w, y + r - k, x + w, y + r),
    lineTo(x + w, y + h - r),
    appendBezierCurve(x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h),
    lineTo(x + r, y + h),
    appendBezierCurve(x + r - k, y + h, x, y + h - r + k, x, y + h - r),
    lineTo(x, y + r),
    appendBezierCurve(x, y + r - k, x + r - k, y, x + r, y),
    closePath(),
  ];
}

function ellipsePath(x: number, y: number, w: number, h: number): PDFOperator[] {
  const rx = Math.abs(w) / 2;
  const ry = Math.abs(h) / 2;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return [
    moveTo(cx + rx, cy),
    appendBezierCurve(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry),
    appendBezierCurve(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy),
    appendBezierCurve(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry),
    appendBezierCurve(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy),
    closePath(),
  ];
}

/** Freehand ink, smoothed with the same midpoint quadratic curves as the canvas renderer. */
function freedraw(el: FreedrawElement): PDFOperator[] {
  const color = parseColor(el.strokeColor);
  const pts = el.points.map((p) => ({ x: el.x + p.x, y: el.y + p.y }));
  if (!color || pts.length < 2) return [];
  const ops: PDFOperator[] = [
    setLineWidth(el.strokeWidth),
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
    setDashPattern(getStrokeLineDash(el.strokeStyle, el.strokeWidth), 0),
    setStrokingRgbColor(...color.rgb),
    moveTo(pts[0].x, pts[0].y),
  ];
  let current = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    const control = pts[i];
    const end = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 };
    ops.push(
      appendBezierCurve(
        current.x + (2 / 3) * (control.x - current.x),
        current.y + (2 / 3) * (control.y - current.y),
        end.x + (2 / 3) * (control.x - end.x),
        end.y + (2 / 3) * (control.y - end.y),
        end.x,
        end.y
      )
    );
    current = end;
  }
  const last = pts[pts.length - 1];
  ops.push(lineTo(last.x, last.y), stroke());
  return ops;
}
