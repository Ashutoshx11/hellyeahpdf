export interface PageSize {
  width: number;
  height: number;
}

export type WorkerRequest =
  | { type: "open"; id: number; sourceId: string; bytes: ArrayBuffer; password?: string }
  | { type: "render"; id: number; sourceId: string; pageIndex: number; scale: number }
  | { type: "close"; id: number; sourceId: string };

export type WorkerResponse =
  | { type: "opened"; id: number; pages: PageSize[] }
  | { type: "rendered"; id: number; bitmap: ImageBitmap }
  | { type: "closed"; id: number }
  | { type: "error"; id: number; message: string; code?: number };

/** PDFium FPDF_GetLastError codes. */
export const PDF_ERROR_PASSWORD = 4;
