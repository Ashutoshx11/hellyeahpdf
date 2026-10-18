/// <reference lib="webworker" />
import { init, type WrappedPdfiumModule } from "@embedpdf/pdfium";
import type { PageSize, WorkerRequest, WorkerResponse } from "./protocol";

const WASM_URL = "/pdfium/pdfium.wasm";
const FPDFBITMAP_BGRA = 4;
const FPDF_ANNOT = 0x01;
const FPDF_REVERSE_BYTE_ORDER = 0x10;

declare const self: DedicatedWorkerGlobalScope;

let pdfiumPromise: Promise<WrappedPdfiumModule> | null = null;

function getPdfium() {
  if (!pdfiumPromise) {
    pdfiumPromise = (async () => {
      const response = await fetch(WASM_URL);
      if (!response.ok) throw new Error(`Failed to load PDF engine (${response.status})`);
      const pdfium = await init({ wasmBinary: await response.arrayBuffer() });
      pdfium.PDFiumExt_Init();
      return pdfium;
    })();
  }
  return pdfiumPromise;
}

// The Emscripten module exposes its heap at runtime, but the package's types omit it.
const heap = (pdfium: WrappedPdfiumModule) => (pdfium.pdfium as unknown as { HEAPU8: Uint8Array }).HEAPU8;

// PDFium reads from the buffer for as long as the document is open, so it stays allocated until close.
const documents = new Map<string, { doc: number; dataPtr: number }>();

function post(message: WorkerResponse, transfer: Transferable[] = []) {
  self.postMessage(message, transfer);
}

async function open(pdfium: WrappedPdfiumModule, sourceId: string, bytes: ArrayBuffer, password = "") {
  const existing = documents.get(sourceId);
  if (existing) return readPageSizes(pdfium, existing.doc);

  const data = new Uint8Array(bytes);
  const dataPtr = pdfium.pdfium.wasmExports.malloc(data.length);
  heap(pdfium).set(data, dataPtr);

  const doc = pdfium.FPDF_LoadMemDocument(dataPtr, data.length, password);
  if (!doc) {
    const code = pdfium.FPDF_GetLastError();
    pdfium.pdfium.wasmExports.free(dataPtr);
    throw Object.assign(new Error(`Could not open PDF (error ${code})`), { code });
  }

  documents.set(sourceId, { doc, dataPtr });
  return readPageSizes(pdfium, doc);
}

function readPageSizes(pdfium: WrappedPdfiumModule, doc: number): PageSize[] {
  const count = pdfium.FPDF_GetPageCount(doc);
  const sizePtr = pdfium.pdfium.wasmExports.malloc(8);
  const pages: PageSize[] = [];
  for (let i = 0; i < count; i++) {
    pdfium.FPDF_GetPageSizeByIndexF(doc, i, sizePtr);
    pages.push({
      width: pdfium.pdfium.getValue(sizePtr, "float"),
      height: pdfium.pdfium.getValue(sizePtr + 4, "float"),
    });
  }
  pdfium.pdfium.wasmExports.free(sizePtr);
  return pages;
}

async function render(pdfium: WrappedPdfiumModule, sourceId: string, pageIndex: number, scale: number) {
  const entry = documents.get(sourceId);
  if (!entry) throw new Error("Document is not open");

  const page = pdfium.FPDF_LoadPage(entry.doc, pageIndex);
  if (!page) throw new Error(`Could not load page ${pageIndex + 1}`);

  const sizePtr = pdfium.pdfium.wasmExports.malloc(8);
  pdfium.FPDF_GetPageSizeByIndexF(entry.doc, pageIndex, sizePtr);
  const width = Math.max(1, Math.round(pdfium.pdfium.getValue(sizePtr, "float") * scale));
  const height = Math.max(1, Math.round(pdfium.pdfium.getValue(sizePtr + 4, "float") * scale));
  pdfium.pdfium.wasmExports.free(sizePtr);

  const bitmap = pdfium.FPDFBitmap_CreateEx(width, height, FPDFBITMAP_BGRA, 0, 0);
  try {
    pdfium.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
    pdfium.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER);

    const bufferPtr = pdfium.FPDFBitmap_GetBuffer(bitmap);
    const stride = pdfium.FPDFBitmap_GetStride(bitmap);
    const pixels = new Uint8ClampedArray(width * height * 4);
    const memory = heap(pdfium);
    if (stride === width * 4) {
      pixels.set(memory.subarray(bufferPtr, bufferPtr + pixels.length));
    } else {
      for (let row = 0; row < height; row++) {
        const start = bufferPtr + row * stride;
        pixels.set(memory.subarray(start, start + width * 4), row * width * 4);
      }
    }
    return await createImageBitmap(new ImageData(pixels, width, height));
  } finally {
    pdfium.FPDFBitmap_Destroy(bitmap);
    pdfium.FPDF_ClosePage(page);
  }
}

/** Sub-point precision for FPDF_PageToDevice, which only returns whole device pixels. */
const DEVICE_PRECISION = 16;

/** Maps PDF user-space points to the top-left-origin space pages are rendered in (handles /Rotate and box offsets). */
function pageMapper(pdfium: WrappedPdfiumModule, page: number, doc: number, pageIndex: number) {
  const sizePtr = pdfium.pdfium.wasmExports.malloc(8);
  pdfium.FPDF_GetPageSizeByIndexF(doc, pageIndex, sizePtr);
  const width = pdfium.pdfium.getValue(sizePtr, "float");
  const height = pdfium.pdfium.getValue(sizePtr + 4, "float");
  pdfium.pdfium.wasmExports.free(sizePtr);
  const out = pdfium.pdfium.wasmExports.malloc(8);
  const sizeX = Math.round(width * DEVICE_PRECISION);
  const sizeY = Math.round(height * DEVICE_PRECISION);
  return {
    map(x: number, y: number): [number, number] {
      pdfium.FPDF_PageToDevice(page, 0, 0, sizeX, sizeY, 0, x, y, out, out + 4);
      return [pdfium.pdfium.getValue(out, "i32") / DEVICE_PRECISION, pdfium.pdfium.getValue(out + 4, "i32") / DEVICE_PRECISION];
    },
    free() {
      pdfium.pdfium.wasmExports.free(out);
    },
  };
}

function pageText(pdfium: WrappedPdfiumModule, sourceId: string, pageIndex: number) {
  const entry = documents.get(sourceId);
  if (!entry) throw new Error("Document is not open");
  const page = pdfium.FPDF_LoadPage(entry.doc, pageIndex);
  if (!page) throw new Error(`Could not load page ${pageIndex + 1}`);
  const textPage = pdfium.FPDFText_LoadPage(page);
  const mapper = pageMapper(pdfium, page, entry.doc, pageIndex);
  const rect = pdfium.pdfium.wasmExports.malloc(16);
  try {
    const count = textPage ? Math.max(0, pdfium.FPDFText_CountChars(textPage)) : 0;
    const units: string[] = new Array(count);
    const boxes = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const code = pdfium.FPDFText_GetUnicode(textPage, i);
      units[i] = code > 0xffff ? "\ufffd" : String.fromCharCode(code);
      if (!pdfium.FPDFText_GetLooseCharBox(textPage, i, rect)) continue;
      const left = pdfium.pdfium.getValue(rect, "float");
      const top = pdfium.pdfium.getValue(rect + 4, "float");
      const right = pdfium.pdfium.getValue(rect + 8, "float");
      const bottom = pdfium.pdfium.getValue(rect + 12, "float");
      const [x1, y1] = mapper.map(left, top);
      const [x2, y2] = mapper.map(right, bottom);
      boxes[i * 4] = Math.min(x1, x2);
      boxes[i * 4 + 1] = Math.min(y1, y2);
      boxes[i * 4 + 2] = Math.abs(x2 - x1);
      boxes[i * 4 + 3] = Math.abs(y2 - y1);
    }
    return { text: units.join(""), boxes };
  } finally {
    pdfium.pdfium.wasmExports.free(rect);
    mapper.free();
    if (textPage) pdfium.FPDFText_ClosePage(textPage);
    pdfium.FPDF_ClosePage(page);
  }
}

function close(pdfium: WrappedPdfiumModule, sourceId: string) {
  const entry = documents.get(sourceId);
  if (!entry) return;
  pdfium.FPDF_CloseDocument(entry.doc);
  pdfium.pdfium.wasmExports.free(entry.dataPtr);
  documents.delete(sourceId);
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    const pdfium = await getPdfium();
    switch (request.type) {
      case "open":
        post({ type: "opened", id: request.id, pages: await open(pdfium, request.sourceId, request.bytes, request.password) });
        break;
      case "render": {
        const bitmap = await render(pdfium, request.sourceId, request.pageIndex, request.scale);
        post({ type: "rendered", id: request.id, bitmap }, [bitmap]);
        break;
      }
      case "text": {
        const { text, boxes } = pageText(pdfium, request.sourceId, request.pageIndex);
        post({ type: "text", id: request.id, text, boxes }, [boxes.buffer]);
        break;
      }
      case "close":
        close(pdfium, request.sourceId);
        post({ type: "closed", id: request.id });
        break;
    }
  } catch (error) {
    post({
      type: "error",
      id: request.id,
      message: error instanceof Error ? error.message : String(error),
      code: (error as { code?: number }).code,
    });
  }
};
