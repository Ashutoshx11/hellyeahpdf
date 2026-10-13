import type { CanvasElement, Point, RectangleElement, StrokeStyle, Sloppiness } from "./types";
import { getBoundingBox } from "./elements";

// Get dash array based on stroke style
function getStrokeDash(style: StrokeStyle, strokeWidth: number): number[] {
  switch (style) {
    case "dashed":
      return [strokeWidth * 4, strokeWidth * 2];
    case "dotted":
      return [strokeWidth, strokeWidth * 2];
    case "solid":
    default:
      return [];
  }
}

// Add hand-drawn effect based on sloppiness
function getSloppyOffset(sloppiness: Sloppiness): number {
  switch (sloppiness) {
    case "architect":
      return 0; // No randomness
    case "artist":
      return 1; // Slight randomness
    case "cartoonist":
      return 3; // More randomness
    default:
      return 1;
  }
}

// Generate a slightly random offset for hand-drawn effect
function jitter(value: number, amount: number): number {
  if (amount === 0) return value;
  return value + (Math.random() - 0.5) * amount * 2;
}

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
  
  // Apply stroke style (dashed, dotted, solid)
  const dashArray = getStrokeDash(element.strokeStyle, element.strokeWidth);
  ctx.setLineDash(dashArray);

  // Apply rotation if any
  if (element.angle !== 0) {
    const cx = element.x + element.width / 2;
    const cy = element.y + element.height / 2;
    ctx.translate(cx, cy);
    ctx.rotate(element.angle);
    ctx.translate(-cx, -cy);
  }

  const sloppyAmount = getSloppyOffset(element.sloppiness);

  switch (element.type) {
    case "rectangle":
      renderRectangle(ctx, element, sloppyAmount);
      break;
    case "ellipse":
      renderEllipse(ctx, element, sloppyAmount);
      break;
    case "line":
      renderLine(ctx, element, sloppyAmount);
      break;
    case "arrow":
      renderArrow(ctx, element, sloppyAmount);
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
  element: RectangleElement,
  sloppyAmount: number
) {
  const { x, y, width, height, edgeStyle, fillColor } = element;
  
  // Calculate corner radius based on edge style
  const roundness = edgeStyle === "round" ? Math.min(Math.abs(width), Math.abs(height)) * 0.1 : 0;
  
  if (sloppyAmount === 0) {
    // Architect mode - clean lines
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
  } else {
    // Hand-drawn style with jitter
    const corners = [
      { x: jitter(x, sloppyAmount), y: jitter(y, sloppyAmount) },
      { x: jitter(x + width, sloppyAmount), y: jitter(y, sloppyAmount) },
      { x: jitter(x + width, sloppyAmount), y: jitter(y + height, sloppyAmount) },
      { x: jitter(x, sloppyAmount), y: jitter(y + height, sloppyAmount) },
    ];
    
    ctx.beginPath();
    
    if (roundness > 0) {
      // Rounded corners with slight jitter
      const r = roundness;
      ctx.moveTo(corners[0].x + r, corners[0].y);
      ctx.lineTo(corners[1].x - r, corners[1].y);
      ctx.quadraticCurveTo(corners[1].x, corners[1].y, corners[1].x, corners[1].y + r);
      ctx.lineTo(corners[2].x, corners[2].y - r);
      ctx.quadraticCurveTo(corners[2].x, corners[2].y, corners[2].x - r, corners[2].y);
      ctx.lineTo(corners[3].x + r, corners[3].y);
      ctx.quadraticCurveTo(corners[3].x, corners[3].y, corners[3].x, corners[3].y - r);
      ctx.lineTo(corners[0].x, corners[0].y + r);
      ctx.quadraticCurveTo(corners[0].x, corners[0].y, corners[0].x + r, corners[0].y);
    } else {
      // Sharp corners
      ctx.moveTo(corners[0].x, corners[0].y);
      ctx.lineTo(corners[1].x, corners[1].y);
      ctx.lineTo(corners[2].x, corners[2].y);
      ctx.lineTo(corners[3].x, corners[3].y);
      ctx.closePath();
    }
    
    if (fillColor !== "transparent") {
      ctx.fill();
    }
    ctx.stroke();
  }
}

function renderEllipse(
  ctx: CanvasRenderingContext2D, 
  element: CanvasElement,
  sloppyAmount: number
) {
  const { x, y, width, height, fillColor } = element;
  const cx = x + width / 2;
  const cy = y + height / 2;
  const rx = Math.abs(width / 2);
  const ry = Math.abs(height / 2);

  if (sloppyAmount === 0) {
    // Clean ellipse
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    
    if (fillColor !== "transparent") {
      ctx.fill();
    }
    ctx.stroke();
  } else {
    // Hand-drawn ellipse using bezier curves with jitter
    ctx.beginPath();
    
    // Approximate ellipse with 4 bezier curves
    const kappa = 0.5522848; // Magic number for bezier approximation of circle
    const ox = rx * kappa;
    const oy = ry * kappa;
    
    ctx.moveTo(cx - rx, cy);
    ctx.bezierCurveTo(
      jitter(cx - rx, sloppyAmount), jitter(cy - oy, sloppyAmount),
      jitter(cx - ox, sloppyAmount), jitter(cy - ry, sloppyAmount),
      jitter(cx, sloppyAmount), jitter(cy - ry, sloppyAmount)
    );
    ctx.bezierCurveTo(
      jitter(cx + ox, sloppyAmount), jitter(cy - ry, sloppyAmount),
      jitter(cx + rx, sloppyAmount), jitter(cy - oy, sloppyAmount),
      jitter(cx + rx, sloppyAmount), jitter(cy, sloppyAmount)
    );
    ctx.bezierCurveTo(
      jitter(cx + rx, sloppyAmount), jitter(cy + oy, sloppyAmount),
      jitter(cx + ox, sloppyAmount), jitter(cy + ry, sloppyAmount),
      jitter(cx, sloppyAmount), jitter(cy + ry, sloppyAmount)
    );
    ctx.bezierCurveTo(
      jitter(cx - ox, sloppyAmount), jitter(cy + ry, sloppyAmount),
      jitter(cx - rx, sloppyAmount), jitter(cy + oy, sloppyAmount),
      jitter(cx - rx, sloppyAmount), jitter(cy, sloppyAmount)
    );
    
    if (fillColor !== "transparent") {
      ctx.fill();
    }
    ctx.stroke();
  }
}

function renderLine(
  ctx: CanvasRenderingContext2D,
  element: CanvasElement & { points: Point[] },
  sloppyAmount: number
) {
  const { x, y, points } = element;
  if (points.length < 2) return;

  ctx.beginPath();
  ctx.moveTo(
    jitter(x + points[0].x, sloppyAmount), 
    jitter(y + points[0].y, sloppyAmount)
  );
  
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(
      jitter(x + points[i].x, sloppyAmount), 
      jitter(y + points[i].y, sloppyAmount)
    );
  }
  ctx.stroke();
}

function renderArrow(
  ctx: CanvasRenderingContext2D,
  element: CanvasElement & { points: Point[]; endArrowhead: string | null },
  sloppyAmount: number
) {
  const { x, y, points, endArrowhead } = element;
  if (points.length < 2) return;

  // Draw line
  ctx.beginPath();
  ctx.moveTo(
    jitter(x + points[0].x, sloppyAmount), 
    jitter(y + points[0].y, sloppyAmount)
  );
  
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(
      jitter(x + points[i].x, sloppyAmount), 
      jitter(y + points[i].y, sloppyAmount)
    );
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
      jitter(tipX - arrowLength * Math.cos(angle - arrowAngle), sloppyAmount),
      jitter(tipY - arrowLength * Math.sin(angle - arrowAngle), sloppyAmount)
    );
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(
      jitter(tipX - arrowLength * Math.cos(angle + arrowAngle), sloppyAmount),
      jitter(tipY - arrowLength * Math.sin(angle + arrowAngle), sloppyAmount)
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
