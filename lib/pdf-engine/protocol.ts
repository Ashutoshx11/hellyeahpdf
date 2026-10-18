export interface PageSize {
  width: number;
  height: number;
}

/** A change to one object on a PDF page; offsets are in page points, top-left origin. */
export interface ObjectEdit {
  deleted?: boolean;
  dx?: number;
  dy?: number;
  /** #rrggbb for text and fills; paths also get it as their stroke. */
  color?: string;
  /** Replacement text for a text object. */
  text?: string;
}

/** Edits keyed by the object's index in the page's original object list. */
export type PageEdits = Record<number, ObjectEdit>;

export type PdfObjectKind = "text" | "path" | "image" | "shading" | "form" | "unknown";

export interface PdfObjectInfo {
  index: number;
  kind: PdfObjectKind;
  /** [x, y, width, height] in page points, top-left origin, as rendered. */
  box: [number, number, number, number];
  text?: string;
  fontSize?: number;
  /** #rrggbb fill (text color for text objects), when it has one. */
  color?: string;
}

export type WorkerRequest =
  | { type: "open"; id: number; sourceId: string; bytes: ArrayBuffer; password?: string }
  | { type: "render"; id: number; sourceId: string; pageIndex: number; scale: number; edits?: PageEdits }
  | { type: "text"; id: number; sourceId: string; pageIndex: number }
  | { type: "objects"; id: number; sourceId: string; pageIndex: number }
  /** The whole document with `edits` applied to page `pageIndex`, as PDF bytes. */
  | { type: "save"; id: number; sourceId: string; pageIndex: number; edits: PageEdits }
  | { type: "close"; id: number; sourceId: string };

/**
 * A page's text, one UTF-16 unit per PDFium character (characters outside the BMP become U+FFFD),
 * with each character's box as [x, y, width, height] in page points, top-left origin, as rendered.
 */
export interface PageText {
  text: string;
  boxes: Float32Array;
}

export type WorkerResponse =
  | { type: "opened"; id: number; pages: PageSize[] }
  | { type: "rendered"; id: number; bitmap: ImageBitmap }
  | ({ type: "text"; id: number } & PageText)
  | { type: "objects"; id: number; objects: PdfObjectInfo[] }
  | { type: "saved"; id: number; bytes: ArrayBuffer }
  | { type: "closed"; id: number }
  | { type: "error"; id: number; message: string; code?: number };

export const hasEdits = (edits: PageEdits | undefined): edits is PageEdits => !!edits && Object.keys(edits).length > 0;

const editKeys = new WeakMap<PageEdits, string>();

/** Stable string for a set of edits ("" for none), used in cache keys. */
export function editsKey(edits: PageEdits | undefined): string {
  if (!hasEdits(edits)) return "";
  let key = editKeys.get(edits);
  if (key === undefined) {
    key = JSON.stringify(
      Object.keys(edits)
        .map(Number)
        .sort((a, b) => a - b)
        .map((i) => [i, edits[i].deleted ? 1 : 0, edits[i].dx ?? 0, edits[i].dy ?? 0, edits[i].color ?? "", edits[i].text ?? null])
    );
    editKeys.set(edits, key);
  }
  return key;
}

/** PDFium FPDF_GetLastError codes. */
export const PDF_ERROR_PASSWORD = 4;
