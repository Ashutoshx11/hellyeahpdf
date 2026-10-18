export interface PageSize {
  width: number;
  height: number;
}

export type WorkerRequest =
  | { type: "open"; id: number; sourceId: string; bytes: ArrayBuffer; password?: string }
  | { type: "render"; id: number; sourceId: string; pageIndex: number; scale: number }
  | { type: "text"; id: number; sourceId: string; pageIndex: number }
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
  | { type: "closed"; id: number }
  | { type: "error"; id: number; message: string; code?: number };

/** PDFium FPDF_GetLastError codes. */
export const PDF_ERROR_PASSWORD = 4;
