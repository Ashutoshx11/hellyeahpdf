import rough from "roughjs";
import type { RoughCanvas } from "roughjs/bin/canvas";
import type { Options } from "roughjs/bin/core";
import type {
  ArrowElement,
  CanvasElement,
  EllipseElement,
  FreedrawElement,
  LineElement,
  Point,
  RectangleElement,
  StrokeStyle,
  Sloppiness,
  TextElement,
} from "./types";
import { getBoundingBox } from "./elements";
import { LINE_HEIGHT } from "./fonts";
import { NOTE_COLORS, noteShape, noteText } from "./notes";

let resolveImage: (imageId: string) => CanvasImageSource | null = () => null;

/** Where image elements get their pixels (the editor's image store). */
export function setImageResolver(resolver: (imageId: string) => CanvasImageSource | null) {
  resolveImage = resolver;
}

type RenderOptions = Options & {
  roughness: number;
  seed: number;
  stroke: string;
  strokeLineDash: number[];
  strokeWidth: number;
};

// Get roughness value based on sloppiness
function getRoughness(sloppiness: Sloppiness): number {
  switch (sloppiness) {
    case "architect":
      return 0; // Clean lines
    case "artist":
      return 1; // Default hand-drawn
    case "cartoonist":
      return 2.5; // Very sketchy
    default:
      return 1;
  }
}

// Get stroke dash array based on stroke style
export function getStrokeLineDash(style: StrokeStyle, strokeWidth: number): number[] {
  switch (style) {
    case "dashed":
      return [8, 8 + strokeWidth];
    case "dotted":
      return [1.5, 6 + strokeWidth];
    case "solid":
    default:
      return [];
  }
}

// Get bowing value (curve of lines) based on sloppiness
function getBowing(sloppiness: Sloppiness): number {
  switch (sloppiness) {
    case "architect":
      return 0;
    case "artist":
      return 1;
    case "cartoonist":
      return 2;
    default:
      return 1;
  }
}

export function renderElement(
  ctx: CanvasRenderingContext2D,
  element: CanvasElement,
  isSelected: boolean = false
) {
  if (element.isDeleted) return;

  ctx.save();

  if (element.angle !== 0) {
    const bounds = getBoundingBox(element);
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;
    ctx.translate(cx, cy);
    ctx.rotate(element.angle);
    ctx.translate(-cx, -cy);
  }

  ctx.save();
  ctx.globalAlpha = element.opacity;
  if (element.shadow) {
    ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
  }

  const rc = rough.canvas(ctx.canvas);
  const options = roughOptions(element);

  switch (element.type) {
    case "rectangle":
      renderRectangle(ctx, rc, element, options);
      break;
    case "ellipse":
      renderEllipse(ctx, rc, element, options);
      break;
    case "line":
      renderLine(ctx, rc, element, options);
      break;
    case "arrow":
      renderArrow(ctx, rc, element, options);
      break;
    case "freedraw":
      renderFreedraw(ctx, element);
      break;
    case "text":
      renderText(ctx, element);
      break;
    case "image": {
      const source = resolveImage(element.imageId);
      if (source) {
        ctx.drawImage(source, element.x, element.y, element.width, element.height);
      } else {
        ctx.fillStyle = "rgba(127, 127, 127, 0.25)";
        ctx.fillRect(element.x, element.y, element.width, element.height);
      }
      break;
    }
  }

  ctx.restore();

  if (isSelected) {
    renderSelectionBox(ctx, element);
  }

  ctx.restore();
}

/** rough.js options for an element; the PDF exporter feeds the same options to rough's generator so shapes match. */
export function roughOptions(element: CanvasElement): RenderOptions {
  return {
    stroke: element.strokeColor,
    strokeWidth: element.strokeWidth,
    fill: element.fillColor !== "transparent" ? element.fillColor : undefined,
    fillStyle: "solid",
    roughness: getRoughness(element.sloppiness),
    bowing: getBowing(element.sloppiness),
    strokeLineDash: getStrokeLineDash(element.strokeStyle, element.strokeWidth),
    seed: hashCode(element.id),
  };
}

/** The two barb end points of an arrow's head, in world coordinates, or null when it has none. */
export function arrowheadBarbs(element: ArrowElement): { tip: Point; barbs: [Point, Point] } | null {
  const { x, y, points, endArrowhead } = element;
  if (endArrowhead !== "arrow" || points.length < 2) return null;
  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  const angle = Math.atan2(last.y - prev.y, last.x - prev.x);
  const length = 15;
  const spread = Math.PI / 6;
  const tip = { x: x + last.x, y: y + last.y };
  return {
    tip,
    barbs: [
      { x: tip.x - length * Math.cos(angle - spread), y: tip.y - length * Math.sin(angle - spread) },
      { x: tip.x - length * Math.cos(angle + spread), y: tip.y - length * Math.sin(angle + spread) },
    ],
  };
}

export function getCornerRadius(element: RectangleElement): number {
  if (element.edgeStyle !== "round") return 0;
  const max = Math.min(Math.abs(element.width), Math.abs(element.height)) / 2;
  return Math.min(element.cornerRadius ?? Math.min(Math.abs(element.width), Math.abs(element.height)) * 0.15, max);
}

/** SVG path of a rounded rectangle; rough.js has no rounded rectangle of its own. */
export function roundedRectPath(x: number, y: number, w: number, h: number, r: number) {
  return `M ${x + r} ${y} L ${x + w - r} ${y} Q ${x + w} ${y} ${x + w} ${y + r} L ${x + w} ${y + h - r} Q ${x + w} ${y + h} ${x + w - r} ${y + h} L ${x + r} ${y + h} Q ${x} ${y + h} ${x} ${y + h - r} L ${x} ${y + r} Q ${x} ${y} ${x + r} ${y} Z`;
}

// Simple hash function for consistent randomness
function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash);
}

function renderRectangle(
  ctx: CanvasRenderingContext2D,
  rc: RoughCanvas,
  element: RectangleElement,
  options: RenderOptions
) {
  const { x, y, width, height } = element;
  const roundness = getCornerRadius(element);

  // For architect mode (roughness 0), use native canvas for cleaner lines
  if (options.roughness === 0) {

    ctx.beginPath();
    ctx.strokeStyle = options.stroke;
    ctx.lineWidth = options.strokeWidth;
    ctx.setLineDash(options.strokeLineDash || []);
    
    if (roundness > 0) {
      ctx.roundRect(x, y, width, height, roundness);
    } else {
      ctx.rect(x, y, width, height);
    }
    
    if (options.fill) {
      ctx.fillStyle = options.fill;
      ctx.fill();
    }
    ctx.stroke();
    return;
  }

  // For hand-drawn styles, use rough.js
  if (roundness > 0) {
    rc.path(roundedRectPath(x, y, width, height, roundness), options);
  } else {
    rc.rectangle(x, y, width, height, options);
  }
}

function renderEllipse(
  ctx: CanvasRenderingContext2D,
  rc: RoughCanvas,
  element: EllipseElement,
  options: RenderOptions
) {
  const { x, y, width, height } = element;
  const cx = x + width / 2;
  const cy = y + height / 2;

  // For architect mode, use native canvas
  if (options.roughness === 0) {
    ctx.beginPath();
    ctx.strokeStyle = options.stroke;
    ctx.lineWidth = options.strokeWidth;
    ctx.setLineDash(options.strokeLineDash || []);
    ctx.ellipse(cx, cy, Math.abs(width / 2), Math.abs(height / 2), 0, 0, Math.PI * 2);
    
    if (options.fill) {
      ctx.fillStyle = options.fill;
      ctx.fill();
    }
    ctx.stroke();
    return;
  }

  rc.ellipse(cx, cy, Math.abs(width), Math.abs(height), options);
}

function renderLine(
  ctx: CanvasRenderingContext2D,
  rc: RoughCanvas,
  element: LineElement,
  options: RenderOptions
) {
  const { x, y, points } = element;
  if (points.length < 2) return;

  // For architect mode, use native canvas
  if (options.roughness === 0) {
    ctx.beginPath();
    ctx.strokeStyle = options.stroke;
    ctx.lineWidth = options.strokeWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash(options.strokeLineDash || []);
    
    ctx.moveTo(x + points[0].x, y + points[0].y);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(x + points[i].x, y + points[i].y);
    }
    ctx.stroke();
    return;
  }

  // Use rough.js for hand-drawn lines
  for (let i = 0; i < points.length - 1; i++) {
    rc.line(
      x + points[i].x,
      y + points[i].y,
      x + points[i + 1].x,
      y + points[i + 1].y,
      { ...options, seed: options.seed + i }
    );
  }
}

function renderArrow(
  ctx: CanvasRenderingContext2D,
  rc: RoughCanvas,
  element: ArrowElement,
  options: RenderOptions
) {
  const { x, y, points } = element;
  if (points.length < 2) return;

  // Draw line part
  if (options.roughness === 0) {
    ctx.beginPath();
    ctx.strokeStyle = options.stroke;
    ctx.lineWidth = options.strokeWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash(options.strokeLineDash || []);
    
    ctx.moveTo(x + points[0].x, y + points[0].y);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(x + points[i].x, y + points[i].y);
    }
    ctx.stroke();
  } else {
    for (let i = 0; i < points.length - 1; i++) {
      rc.line(
        x + points[i].x,
        y + points[i].y,
        x + points[i + 1].x,
        y + points[i + 1].y,
        { ...options, seed: options.seed + i }
      );
    }
  }

  const head = arrowheadBarbs(element);
  if (head) {
    const { x: tipX, y: tipY } = head.tip;
    const [{ x: arrow1X, y: arrow1Y }, { x: arrow2X, y: arrow2Y }] = head.barbs;
    if (options.roughness === 0) {
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(arrow1X, arrow1Y);
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(arrow2X, arrow2Y);
      ctx.stroke();
    } else {
      rc.line(tipX, tipY, arrow1X, arrow1Y, { ...options, seed: options.seed + 100 });
      rc.line(tipX, tipY, arrow2X, arrow2Y, { ...options, seed: options.seed + 101 });
    }
  }
}

function renderFreedraw(
  ctx: CanvasRenderingContext2D,
  element: FreedrawElement
) {
  const { x, y, points, strokeColor, strokeWidth, strokeStyle } = element;
  if (points.length < 2) return;

  // Highlighter ink darkens what's under it instead of covering it, like a real marker on paper.
  if (element.highlighter) ctx.globalCompositeOperation = "multiply";
  ctx.beginPath();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash(getStrokeLineDash(strokeStyle, strokeWidth));
  
  ctx.moveTo(x + points[0].x, y + points[0].y);
  
  // Use quadratic curves for smoother lines
  for (let i = 1; i < points.length - 1; i++) {
    const xc = (points[i].x + points[i + 1].x) / 2;
    const yc = (points[i].y + points[i + 1].y) / 2;
    ctx.quadraticCurveTo(
      x + points[i].x,
      y + points[i].y,
      x + xc,
      y + yc
    );
  }
  
  // Last point
  if (points.length > 1) {
    const lastPoint = points[points.length - 1];
    ctx.lineTo(x + lastPoint.x, y + lastPoint.y);
  }
  
  ctx.stroke();
}

export function renderNotePaper(ctx: CanvasRenderingContext2D, note: TextElement) {
  const { outline, fold } = noteShape(note);
  const trace = (points: Point[]) => {
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
  };
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.22)";
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = note.fillColor === "transparent" ? NOTE_COLORS[0] : note.fillColor;
  trace(outline);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.12)";
  trace(fold);
  ctx.fill();
  ctx.restore();
}

function renderText(
  ctx: CanvasRenderingContext2D,
  element: TextElement
) {
  if (element.note) {
    renderNotePaper(ctx, element);
    renderText(ctx, noteText(element));
    return;
  }
  const { x, y, width, text, fontSize, fontFamily, strokeColor, textAlign } = element;

  ctx.font = `${fontSize}px ${fontFamily}`;
  ctx.fillStyle = strokeColor;
  ctx.textBaseline = "top";
  ctx.textAlign = textAlign;
  const anchorX = textAlign === "center" ? x + width / 2 : textAlign === "right" ? x + width : x;

  const lines = text.split("\n");
  lines.forEach((line, index) => {
    ctx.fillText(line, anchorX, y + index * fontSize * LINE_HEIGHT);
  });
}

function renderSelectionBox(ctx: CanvasRenderingContext2D, element: CanvasElement) {
  const bounds = getBoundingBox(element);
  const padding = 5;
  
  ctx.save();
  ctx.strokeStyle = "#0095ff";
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 5]);
  
  ctx.strokeRect(
    bounds.x - padding,
    bounds.y - padding,
    bounds.width + padding * 2,
    bounds.height + padding * 2
  );
  
  // Draw resize handles
  ctx.fillStyle = "#0095ff";
  ctx.setLineDash([]);
  const handleSize = 8;
  const handles = [
    { x: bounds.x - padding, y: bounds.y - padding },
    { x: bounds.x + bounds.width / 2, y: bounds.y - padding },
    { x: bounds.x + bounds.width + padding, y: bounds.y - padding },
    { x: bounds.x + bounds.width + padding, y: bounds.y + bounds.height / 2 },
    { x: bounds.x + bounds.width + padding, y: bounds.y + bounds.height + padding },
    { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height + padding },
    { x: bounds.x - padding, y: bounds.y + bounds.height + padding },
    { x: bounds.x - padding, y: bounds.y + bounds.height / 2 },
  ];
  
  handles.forEach(handle => {
    ctx.fillRect(
      handle.x - handleSize / 2,
      handle.y - handleSize / 2,
      handleSize,
      handleSize
    );
  });
  
  ctx.restore();
}

export function renderGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scrollX: number,
  scrollY: number,
  zoom: number,
  gridSize: number = 20
) {
  ctx.save();
  ctx.strokeStyle = "#e5e5e5";
  ctx.lineWidth = 1;

  const scaledGridSize = gridSize * zoom;
  const offsetX = (scrollX * zoom) % scaledGridSize;
  const offsetY = (scrollY * zoom) % scaledGridSize;

  ctx.beginPath();
  
  for (let x = offsetX; x < width; x += scaledGridSize) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  
  for (let y = offsetY; y < height; y += scaledGridSize) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  
  ctx.stroke();
  ctx.restore();
}
