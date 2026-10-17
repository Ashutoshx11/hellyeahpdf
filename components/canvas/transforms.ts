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
