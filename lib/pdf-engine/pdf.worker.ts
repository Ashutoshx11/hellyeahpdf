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
