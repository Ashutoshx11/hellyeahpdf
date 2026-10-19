export type PageTemplate = "lined" | "grid" | "dots";

export const PAGE_TEMPLATES: { id: PageTemplate; label: string }[] = [
  { id: "lined", label: "Lined" },
  { id: "grid", label: "Grid" },
  { id: "dots", label: "Dotted" },
];

export interface TemplateMarks {
  /** [x1, y1, x2, y2, color] in page points, top-left origin. */
  lines: [number, number, number, number, string][];
  dots: [number, number][];
  dotRadius: number;
  lineWidth: number;
}

const RULE = "#b9d3ee";
const MARGIN = "#f1a5a5";
const GRID = "#d6dde6";
const DOT = "#b4bcc8";

/** The ruling of a template page sized `width`×`height` points. */
export function templateMarks(template: PageTemplate, width: number, height: number): TemplateMarks {
  const marks: TemplateMarks = { lines: [], dots: [], dotRadius: 0.9, lineWidth: 0.6 };
  if (template === "lined") {
    const spacing = 24;
    for (let y = 72; y < height - 24; y += spacing) marks.lines.push([0, y, width, y, RULE]);
    if (width > 160) marks.lines.push([72, 0, 72, height, MARGIN]);
  } else if (template === "grid") {
    const spacing = 18;
    for (let x = spacing; x < width; x += spacing) marks.lines.push([x, 0, x, height, GRID]);
    for (let y = spacing; y < height; y += spacing) marks.lines.push([0, y, width, y, GRID]);
    marks.lineWidth = 0.5;
  } else {
    const spacing = 18;
    for (let y = spacing; y < height; y += spacing) {
      for (let x = spacing; x < width; x += spacing) marks.dots.push([x, y]);
    }
  }
  return marks;
}

export const TEMPLATE_DOT_COLOR = DOT;

export function drawTemplate(ctx: CanvasRenderingContext2D, template: PageTemplate, width: number, height: number) {
  const marks = templateMarks(template, width, height);
  ctx.save();
  ctx.lineWidth = marks.lineWidth;
  for (const [x1, y1, x2, y2, color] of marks.lines) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  if (marks.dots.length) {
    ctx.fillStyle = TEMPLATE_DOT_COLOR;
    ctx.beginPath();
    for (const [x, y] of marks.dots) {
      ctx.moveTo(x + marks.dotRadius, y);
      ctx.arc(x, y, marks.dotRadius, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.restore();
}
