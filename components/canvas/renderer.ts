import type { CanvasElement, Point } from "./types";
import { getBoundingBox } from "./elements";

export function renderElement(
  ctx: CanvasRenderingContext2D,
  element: CanvasElement,
  isSelected: boolean = false
) {
  if (element.isDeleted) return;

  ctx.save();
  ctx.globalAlpha = element.opacity;
  ctx.strokeStyle = element.strokeColor;
  ctx.fillStyle = element.fillColor;
  ctx.lineWidth = element.strokeWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Apply rotation if any
  if (element.angle !== 0) {
    const cx = element.x + element.width / 2;
    const cy = element.y + element.height / 2;
    ctx.translate(cx, cy);
    ctx.rotate(element.angle);
    ctx.translate(-cx, -cy);
  }

  switch (element.type) {
    case "rectangle":
      renderRectangle(ctx, element);
      break;
    case "ellipse":
      renderEllipse(ctx, element);
      break;
    case "line":
      renderLine(ctx, element);
      break;
    case "arrow":
      renderArrow(ctx, element);
      break;
    case "freedraw":
      renderFreedraw(ctx, element);
      break;
    case "text":
      renderText(ctx, element);
      break;
  }

  ctx.restore();

  // Draw selection box
  if (isSelected) {
    renderSelectionBox(ctx, element);
  }
}

function renderRectangle(
  ctx: CanvasRenderingContext2D,
  element: CanvasElement & { roundness: number }
) {
  const { x, y, width, height, roundness, fillColor } = element;
  
  ctx.beginPath();
  if (roundness > 0) {
    ctx.roundRect(x, y, width, height, roundness);
  } else {
    ctx.rect(x, y, width, height);
  }
  
  if (fillColor !== "transparent") {
    ctx.fill();
  }
  ctx.stroke();
}

function renderEllipse(ctx: CanvasRenderingContext2D, element: CanvasElement) {
  const { x, y, width, height, fillColor } = element;
  const cx = x + width / 2;
  const cy = y + height / 2;
  const rx = width / 2;
  const ry = height / 2;

  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
  
  if (fillColor !== "transparent") {
    ctx.fill();
  }
  ctx.stroke();
}

function renderLine(
  ctx: CanvasRenderingContext2D,
  element: CanvasElement & { points: Point[] }
) {
  const { x, y, points } = element;
  if (points.length < 2) return;

  ctx.beginPath();
  ctx.moveTo(x + points[0].x, y + points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(x + points[i].x, y + points[i].y);
  }
  ctx.stroke();
}

function renderArrow(
  ctx: CanvasRenderingContext2D,
  element: CanvasElement & { points: Point[]; endArrowhead: string | null }
) {
  const { x, y, points, endArrowhead } = element;
  if (points.length < 2) return;

  // Draw line
  ctx.beginPath();
  ctx.moveTo(x + points[0].x, y + points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(x + points[i].x, y + points[i].y);
  }
  ctx.stroke();

  // Draw arrowhead
  if (endArrowhead === "arrow" && points.length >= 2) {
    const lastPoint = points[points.length - 1];
    const prevPoint = points[points.length - 2];
    
    const angle = Math.atan2(
      lastPoint.y - prevPoint.y,
      lastPoint.x - prevPoint.x
    );
    const arrowLength = 15;
    const arrowAngle = Math.PI / 6;

    const tipX = x + lastPoint.x;
    const tipY = y + lastPoint.y;

    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(
      tipX - arrowLength * Math.cos(angle - arrowAngle),
      tipY - arrowLength * Math.sin(angle - arrowAngle)
    );
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(
      tipX - arrowLength * Math.cos(angle + arrowAngle),
      tipY - arrowLength * Math.sin(angle + arrowAngle)
    );
    ctx.stroke();
  }
}

function renderFreedraw(
  ctx: CanvasRenderingContext2D,
  element: CanvasElement & { points: Point[] }
) {
  const { x, y, points } = element;
  if (points.length < 2) return;

  ctx.beginPath();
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

function renderText(
  ctx: CanvasRenderingContext2D,
  element: CanvasElement & { text: string; fontSize: number; fontFamily: string }
) {
  const { x, y, text, fontSize, fontFamily, strokeColor } = element;
  
  ctx.font = `${fontSize}px ${fontFamily}`;
  ctx.fillStyle = strokeColor;
  ctx.textBaseline = "top";
  
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    ctx.fillText(line, x, y + index * fontSize * 1.2);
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
    { x: bounds.x - padding, y: bounds.y - padding }, // top-left
    { x: bounds.x + bounds.width / 2, y: bounds.y - padding }, // top-center
    { x: bounds.x + bounds.width + padding, y: bounds.y - padding }, // top-right
    { x: bounds.x + bounds.width + padding, y: bounds.y + bounds.height / 2 }, // right-center
    { x: bounds.x + bounds.width + padding, y: bounds.y + bounds.height + padding }, // bottom-right
    { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height + padding }, // bottom-center
    { x: bounds.x - padding, y: bounds.y + bounds.height + padding }, // bottom-left
    { x: bounds.x - padding, y: bounds.y + bounds.height / 2 }, // left-center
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
  
  // Vertical lines
  for (let x = offsetX; x < width; x += scaledGridSize) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  
  // Horizontal lines
  for (let y = offsetY; y < height; y += scaledGridSize) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  
  ctx.stroke();
  ctx.restore();
}
