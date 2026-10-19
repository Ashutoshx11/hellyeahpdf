import { nanoid } from "nanoid";
import type { CanvasElement, Point, ElementType, BaseElement, StrokeStyle, Sloppiness, EdgeStyle } from "./types";

export interface CreateElementOptions {
  strokeColor?: string;
  fillColor?: string;
  strokeWidth?: number;
  strokeStyle?: StrokeStyle;
  sloppiness?: Sloppiness;
  edgeStyle?: EdgeStyle;
  opacity?: number;
}

export function createElement(
  type: ElementType,
  x: number,
  y: number,
  options: CreateElementOptions = {}
): CanvasElement {
  const base: Omit<BaseElement, 'type'> = {
    id: nanoid(),
    x,
    y,
    width: 0,
    height: 0,
    angle: 0,
    strokeColor: options.strokeColor || "#ffffff",
    fillColor: options.fillColor || "transparent",
    strokeWidth: options.strokeWidth || 2,
    strokeStyle: options.strokeStyle || "solid",
    sloppiness: options.sloppiness || "artist",
    opacity: options.opacity ?? 1,
    isDeleted: false,
  };

  switch (type) {
    case "rectangle":
      return { 
        ...base, 
        type: "rectangle", 
        edgeStyle: options.edgeStyle || "round" 
      };
    case "ellipse":
      return { ...base, type: "ellipse" };
    case "line":
      return { ...base, type: "line", points: [{ x: 0, y: 0 }] };
    case "arrow":
      return {
        ...base,
        type: "arrow",
        points: [{ x: 0, y: 0 }],
        startArrowhead: null,
        endArrowhead: "arrow",
      };
    case "freedraw":
      return { ...base, type: "freedraw", points: [], pressures: [] };
    case "text":
      return {
        ...base,
        type: "text",
        text: "",
        fontSize: 20,
        fontFamily: "sans-serif",
        textAlign: "left",
      };
    default:
      return { 
        ...base, 
        type: "rectangle", 
        edgeStyle: options.edgeStyle || "round" 
      };
  }
}

export function updateElement<T extends CanvasElement>(
  element: T,
  updates: Partial<T>
): T {
  return { ...element, ...updates };
}

export function getElementAtPosition(
  elements: CanvasElement[],
  x: number,
  y: number,
  zoom: number = 1
): CanvasElement | null {
  // Iterate in reverse to get top-most element first
  for (let i = elements.length - 1; i >= 0; i--) {
    const element = elements[i];
    if (element.isDeleted) continue;
    if (isPointInElement(element, x, y)) {
      return element;
    }
  }
  return null;
}

export function isPointInElement(
  element: CanvasElement,
  px: number,
  py: number,
  threshold: number = 5
): boolean {
  const { x, y, width, height, type } = element;

  switch (type) {
    case "rectangle":
    case "text":
    case "image":
      return (
        px >= x - threshold &&
        px <= x + width + threshold &&
        py >= y - threshold &&
        py <= y + height + threshold
      );

    case "ellipse": {
      const cx = x + width / 2;
      const cy = y + height / 2;
      const rx = width / 2 + threshold;
      const ry = height / 2 + threshold;
      const normalized = Math.pow((px - cx) / rx, 2) + Math.pow((py - cy) / ry, 2);
      return normalized <= 1;
    }

    case "line":
    case "arrow": {
      const points = (element as any).points as Point[];
      for (let i = 0; i < points.length - 1; i++) {
        const p1 = { x: x + points[i].x, y: y + points[i].y };
        const p2 = { x: x + points[i + 1].x, y: y + points[i + 1].y };
        if (distanceToLineSegment(px, py, p1.x, p1.y, p2.x, p2.y) < threshold) {
          return true;
        }
      }
      return false;
    }

    case "freedraw": {
      const points = (element as any).points as Point[];
      for (const point of points) {
        const dist = Math.hypot(px - (x + point.x), py - (y + point.y));
        if (dist < threshold + element.strokeWidth) {
          return true;
        }
      }
      return false;
    }

    default:
      return false;
  }
}

function distanceToLineSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const A = px - x1;
  const B = py - y1;
  const C = x2 - x1;
  const D = y2 - y1;

  const dot = A * C + B * D;
  const lenSq = C * C + D * D;
  let param = -1;

  if (lenSq !== 0) {
    param = dot / lenSq;
  }

  let xx, yy;

  if (param < 0) {
    xx = x1;
    yy = y1;
  } else if (param > 1) {
    xx = x2;
    yy = y2;
  } else {
    xx = x1 + param * C;
    yy = y1 + param * D;
  }

  const dx = px - xx;
  const dy = py - yy;

  return Math.sqrt(dx * dx + dy * dy);
}

export function getBoundingBox(element: CanvasElement): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  if (element.type === "freedraw" || element.type === "line" || element.type === "arrow") {
    const points = (element as any).points as Point[];
    if (points.length === 0) {
      return { x: element.x, y: element.y, width: 0, height: 0 };
    }
    
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const point of points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    
    return {
      x: element.x + minX,
      y: element.y + minY,
      width: maxX - minX,
      height: maxY - minY,
    };
  }
  
  return {
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
  };
}
