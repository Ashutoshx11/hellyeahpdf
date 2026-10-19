import type { ObjectEdit, PageEdits, PdfObjectInfo, PdfObjectKind } from "@/lib/pdf-engine/protocol";
import type { Point } from "../types";
import type { Rect } from "./scene";

export interface PageObject {
  index: number;
  kind: PdfObjectKind;
  /** In page source points (unrotated, top-left origin), with edits applied. */
  rect: Rect;
  text?: string;
  fontSize?: number;
  color?: string;
  edited: boolean;
}

/** The page's objects as they look with `edits` applied; deleted ones are left out. */
export function editedObjects(objects: PdfObjectInfo[], edits: PageEdits | undefined): PageObject[] {
  return objects.flatMap((o) => {
    const edit: ObjectEdit = edits?.[o.index] ?? {};
    if (edit.deleted) return [];
    const [x, y, width, height] = o.box;
    return [
      {
        index: o.index,
        kind: o.kind,
        rect: { x: x + (edit.dx ?? 0), y: y + (edit.dy ?? 0), width, height },
        text: edit.text ?? o.text,
        fontSize: o.fontSize,
        color: edit.color ?? o.color,
        edited: Object.keys(edit).length > 0,
      },
    ];
  });
}

/**
 * The object under `point` (source points). Among overlapping objects the smallest wins,
 * so text and logos are picked before the backgrounds and frames drawn behind them.
 */
export function hitTestObject(objects: PageObject[], point: Point, tolerance: number): PageObject | null {
  let best: PageObject | null = null;
  let bestArea = Infinity;
  for (const o of objects) {
    const r = o.rect;
    if (point.x < r.x - tolerance || point.x > r.x + r.width + tolerance) continue;
    if (point.y < r.y - tolerance || point.y > r.y + r.height + tolerance) continue;
    const area = Math.max(r.width, tolerance) * Math.max(r.height, tolerance);
    if (area < bestArea) {
      best = o;
      bestArea = area;
    }
  }
  return best;
}

export const OBJECT_LABELS: Record<PdfObjectKind, string> = {
  text: "Text",
  path: "Vector",
  image: "Image",
  shading: "Gradient",
  form: "Group",
  unknown: "Object",
};

/** Merges `change` into the edit for object `index`, dropping edits that end up empty. */
export function withObjectEdit(edits: PageEdits | undefined, index: number, change: (edit: ObjectEdit) => ObjectEdit): PageEdits | undefined {
  const next = { ...(edits ?? {}) };
  const edit = change({ ...(next[index] ?? {}) });
  if (!edit.dx) delete edit.dx;
  if (!edit.dy) delete edit.dy;
  if (Object.keys(edit).length === 0) delete next[index];
  else next[index] = edit;
  return Object.keys(next).length > 0 ? next : undefined;
}
