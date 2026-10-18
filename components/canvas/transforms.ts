import type { CanvasElement, Point } from "./types";
import { getBoundingBox } from "./elements";

type Bounds = { x: number; y: number; width: number; height: number };

function hasPoints(element: CanvasElement): element is CanvasElement & { points: Point[] } {
  return element.type === "line" || element.type === "arrow" || element.type === "freedraw";
}

/** Rectangles, ellipses and text drawn up/left end with negative sizes; flip them to positive. */
export function normalizeElement(element: CanvasElement): CanvasElement {
  if (hasPoints(element)) return element;
  let { x, y, width, height } = element;
  if (width < 0) {
    x += width;
    width = -width;
  }
  if (height < 0) {
    y += height;
    height = -height;
  }
  return { ...element, x, y, width, height };
}

export function getCommonBounds(elements: CanvasElement[]): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const element of elements) {
    const b = getBoundingBox(element);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** 2D affine transform in canvas order: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Affine = [number, number, number, number, number, number];

export const applyAffine = (m: Affine, p: Point): Point => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

/** `outer ∘ inner`: apply `inner` first. */
export const multiplyAffine = (outer: Affine, inner: Affine): Affine => [
  outer[0] * inner[0] + outer[2] * inner[1],
  outer[1] * inner[0] + outer[3] * inner[1],
  outer[0] * inner[2] + outer[2] * inner[3],
  outer[1] * inner[2] + outer[3] * inner[3],
  outer[0] * inner[4] + outer[2] * inner[5] + outer[4],
  outer[1] * inner[4] + outer[3] * inner[5] + outer[5],
];

export function invertAffine([a, b, c, d, e, f]: Affine): Affine {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export const sameAffine = (m: Affine | undefined, n: Affine) => !!m && m.every((v, i) => Math.abs(v - n[i]) < 1e-6);

/**
 * Applies a transform made of quarter turns, uniform scale and translation (how pages move) to an element.
 * Boxes stay axis-aligned; text keeps reading left to right and scales its font.
 */
export function transformElement(element: CanvasElement, m: Affine): CanvasElement {
  const scale = Math.hypot(m[0], m[1]);
  if (hasPoints(element)) {
    const origin = applyAffine(m, { x: element.x, y: element.y });
    const points = element.points.map((p) => {
      const q = applyAffine(m, { x: element.x + p.x, y: element.y + p.y });
      return { x: q.x - origin.x, y: q.y - origin.y };
    });
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    return {
      ...element,
      x: origin.x,
      y: origin.y,
      points,
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    } as CanvasElement;
  }
  // Text and pictures stay upright (a page turned sideways moves them, it doesn't stretch them).
  if (element.type === "text" || (element.type === "image" && Math.abs(m[1]) > 1e-9)) {
    const center = applyAffine(m, { x: element.x + element.width / 2, y: element.y + element.height / 2 });
    const width = element.width * scale;
    const height = element.height * scale;
    const box = { width, height, x: center.x - width / 2, y: center.y - height / 2 };
    return element.type === "text" ? { ...element, ...box, fontSize: element.fontSize * scale } : { ...element, ...box };
  }
  const a = applyAffine(m, { x: element.x, y: element.y });
  const b = applyAffine(m, { x: element.x + element.width, y: element.y + element.height });
  return { ...element, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
}

export function translateElement(element: CanvasElement, dx: number, dy: number): CanvasElement {
  return { ...element, x: element.x + dx, y: element.y + dy };
}

export function resizeElement(element: CanvasElement, size: { width?: number; height?: number }): CanvasElement {
  if (!hasPoints(element)) {
    return { ...element, width: size.width ?? element.width, height: size.height ?? element.height };
  }

  const bounds = getBoundingBox(element);
  const originX = bounds.x - element.x;
  const originY = bounds.y - element.y;
  const sx = size.width !== undefined && bounds.width > 0 ? size.width / bounds.width : 1;
  const sy = size.height !== undefined && bounds.height > 0 ? size.height / bounds.height : 1;
  const points = element.points.map((p) => ({
    x: originX + (p.x - originX) * sx,
    y: originY + (p.y - originY) * sy,
  }));
  return { ...element, points, width: element.width * sx, height: element.height * sy } as CanvasElement;
}

export function flipElement(element: CanvasElement, axis: "h" | "v", around: Bounds): CanvasElement {
  const bounds = getBoundingBox(element);
  const mirroredX = around.x + around.x + around.width - (bounds.x + bounds.width);
  const mirroredY = around.y + around.y + around.height - (bounds.y + bounds.height);

  if (!hasPoints(element)) {
    return axis === "h"
      ? { ...element, x: mirroredX, angle: -element.angle }
      : { ...element, y: mirroredY, angle: -element.angle };
  }

  const originX = bounds.x - element.x;
  const originY = bounds.y - element.y;
  const points = element.points.map((p) =>
    axis === "h"
      ? { x: originX + bounds.width - (p.x - originX), y: p.y }
      : { x: p.x, y: originY + bounds.height - (p.y - originY) }
  );
  const flipped = { ...element, points, angle: -element.angle } as CanvasElement;
  return axis === "h" ? translateElement(flipped, mirroredX - bounds.x, 0) : translateElement(flipped, 0, mirroredY - bounds.y);
}

export function alignElements(
  elements: CanvasElement[],
  kind: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom"
): CanvasElement[] {
  const target = getCommonBounds(elements);
  return elements.map((element) => {
    const b = getBoundingBox(element);
    switch (kind) {
      case "left":
        return translateElement(element, target.x - b.x, 0);
      case "hcenter":
        return translateElement(element, target.x + target.width / 2 - (b.x + b.width / 2), 0);
      case "right":
        return translateElement(element, target.x + target.width - (b.x + b.width), 0);
      case "top":
        return translateElement(element, 0, target.y - b.y);
      case "vcenter":
        return translateElement(element, 0, target.y + target.height / 2 - (b.y + b.height / 2));
      case "bottom":
        return translateElement(element, 0, target.y + target.height - (b.y + b.height));
    }
  });
}
