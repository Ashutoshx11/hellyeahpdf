/// <reference lib="webworker" />
import { init, type WrappedPdfiumModule } from "@embedpdf/pdfium";
import type { PageEdits, PageSize, PdfObjectInfo, PdfObjectKind, WorkerRequest, WorkerResponse } from "./protocol";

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
const documents = new Map<string, { doc: number; dataPtr: number; size: number; password: string }>();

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

  documents.set(sourceId, { doc, dataPtr, size: data.length, password });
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

async function render(pdfium: WrappedPdfiumModule, sourceId: string, pageIndex: number, scale: number, edits?: PageEdits) {
  const entry = documents.get(sourceId);
  if (!entry) throw new Error("Document is not open");

  const page = pdfium.FPDF_LoadPage(entry.doc, pageIndex);
  if (!page) throw new Error(`Could not load page ${pageIndex + 1}`);
  // Edits only touch the loaded page objects; the document reloads the page untouched next time.
  if (edits && Object.keys(edits).length > 0) applyEdits(pdfium, page, entry.doc, pageIndex, edits);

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
  const out = pdfium.pdfium.wasmExports.malloc(16);
  const sizeX = Math.round(width * DEVICE_PRECISION);
  const sizeY = Math.round(height * DEVICE_PRECISION);
  return {
    map(x: number, y: number): [number, number] {
      pdfium.FPDF_PageToDevice(page, 0, 0, sizeX, sizeY, 0, x, y, out, out + 4);
      return [pdfium.pdfium.getValue(out, "i32") / DEVICE_PRECISION, pdfium.pdfium.getValue(out + 4, "i32") / DEVICE_PRECISION];
    },
    /** Inverse of `map`: top-left page points to PDF user space. */
    toUser(x: number, y: number): [number, number] {
      pdfium.FPDF_DeviceToPage(page, 0, 0, sizeX, sizeY, 0, Math.round(x * DEVICE_PRECISION), Math.round(y * DEVICE_PRECISION), out, out + 8);
      return [pdfium.pdfium.getValue(out, "double"), pdfium.pdfium.getValue(out + 8, "double")];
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

const OBJECT_KINDS: PdfObjectKind[] = ["unknown", "text", "path", "image", "shading", "form"];
const FPDF_PAGEOBJ_TEXT = 1;
const FPDF_PAGEOBJ_PATH = 2;

const toHex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;

/** Reads a UTF-16LE, NUL-terminated string PDFium wrote at `ptr`. */
function readWide(pdfium: WrappedPdfiumModule, ptr: number, bytes: number) {
  const units = new Uint16Array(heap(pdfium).slice(ptr, ptr + bytes).buffer);
  let end = units.length;
  while (end > 0 && units[end - 1] === 0) end--;
  return String.fromCharCode(...units.subarray(0, end));
}

function writeWide(pdfium: WrappedPdfiumModule, text: string) {
  const ptr = pdfium.pdfium.wasmExports.malloc((text.length + 1) * 2);
  const memory = heap(pdfium);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    memory[ptr + i * 2] = code & 0xff;
    memory[ptr + i * 2 + 1] = code >> 8;
  }
  memory[ptr + text.length * 2] = 0;
  memory[ptr + text.length * 2 + 1] = 0;
  return ptr;
}

function listObjects(pdfium: WrappedPdfiumModule, sourceId: string, pageIndex: number): PdfObjectInfo[] {
  const entry = documents.get(sourceId);
  if (!entry) throw new Error("Document is not open");
  const page = pdfium.FPDF_LoadPage(entry.doc, pageIndex);
  if (!page) throw new Error(`Could not load page ${pageIndex + 1}`);
  const textPage = pdfium.FPDFText_LoadPage(page);
  const mapper = pageMapper(pdfium, page, entry.doc, pageIndex);
  const scratch = pdfium.pdfium.wasmExports.malloc(16);
  const objects: PdfObjectInfo[] = [];
  try {
    const count = pdfium.FPDFPage_CountObjects(page);
    for (let index = 0; index < count; index++) {
      const obj = pdfium.FPDFPage_GetObject(page, index);
      if (!obj || !pdfium.FPDFPageObj_GetBounds(obj, scratch, scratch + 4, scratch + 8, scratch + 12)) continue;
      const [x1, y1] = mapper.map(pdfium.pdfium.getValue(scratch, "float"), pdfium.pdfium.getValue(scratch + 4, "float"));
      const [x2, y2] = mapper.map(pdfium.pdfium.getValue(scratch + 8, "float"), pdfium.pdfium.getValue(scratch + 12, "float"));
      const type = pdfium.FPDFPageObj_GetType(obj);
      const info: PdfObjectInfo = {
        index,
        kind: OBJECT_KINDS[type] ?? "unknown",
        box: [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)],
      };
      if (pdfium.FPDFPageObj_GetFillColor(obj, scratch, scratch + 4, scratch + 8, scratch + 12)) {
        const [r, g, b] = [0, 4, 8].map((o) => pdfium.pdfium.getValue(scratch + o, "i32") & 0xff);
        info.color = toHex(r, g, b);
      }
      if (type === FPDF_PAGEOBJ_TEXT && textPage) {
        const bytes = pdfium.FPDFTextObj_GetText(obj, textPage, 0, 0);
        if (bytes > 2) {
          const buffer = pdfium.pdfium.wasmExports.malloc(bytes);
          pdfium.FPDFTextObj_GetText(obj, textPage, buffer, bytes);
          info.text = readWide(pdfium, buffer, bytes);
          pdfium.pdfium.wasmExports.free(buffer);
        }
        if (pdfium.FPDFTextObj_GetFontSize(obj, scratch)) {
          const nominal = pdfium.pdfium.getValue(scratch, "float");
          const matrix = pdfium.pdfium.wasmExports.malloc(24);
          const [a, b, c, d] = pdfium.FPDFPageObj_GetMatrix(obj, matrix)
            ? [0, 4, 8, 12].map((o) => pdfium.pdfium.getValue(matrix + o, "float"))
            : [1, 0, 0, 1];
          pdfium.pdfium.wasmExports.free(matrix);
          const size = nominal * Math.sqrt(Math.abs(a * d - b * c));
          if (size > 0) info.fontSize = Math.round(size * 10) / 10;
        }
      }
      objects.push(info);
    }
    return objects;
  } finally {
    pdfium.pdfium.wasmExports.free(scratch);
    mapper.free();
    if (textPage) pdfium.FPDFText_ClosePage(textPage);
    pdfium.FPDF_ClosePage(page);
  }
}

/** Applies object edits to a loaded page in memory. Removals go last, highest index first, so indices stay valid. */
function applyEdits(pdfium: WrappedPdfiumModule, page: number, doc: number, pageIndex: number, edits: PageEdits) {
  const count = pdfium.FPDFPage_CountObjects(page);
  const mapper = pageMapper(pdfium, page, doc, pageIndex);
  const scratch = pdfium.pdfium.wasmExports.malloc(16);
  const removals: number[] = [];
  try {
    for (const [key, edit] of Object.entries(edits)) {
      const index = Number(key);
      if (!(index >= 0 && index < count)) continue;
      if (edit.deleted) {
        removals.push(index);
        continue;
      }
      const obj = pdfium.FPDFPage_GetObject(page, index);
      if (!obj) continue;
      const type = pdfium.FPDFPageObj_GetType(obj);
      if (edit.dx || edit.dy) {
        const [ux0, uy0] = mapper.toUser(0, 0);
        const [ux1, uy1] = mapper.toUser(edit.dx ?? 0, edit.dy ?? 0);
        pdfium.FPDFPageObj_Transform(obj, 1, 0, 0, 1, ux1 - ux0, uy1 - uy0);
      }
      if (edit.color) {
        const n = parseInt(edit.color.slice(1), 16);
        const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        const alpha = pdfium.FPDFPageObj_GetFillColor(obj, scratch, scratch + 4, scratch + 8, scratch + 12)
          ? pdfium.pdfium.getValue(scratch + 12, "i32") & 0xff
          : 255;
        pdfium.FPDFPageObj_SetFillColor(obj, r, g, b, alpha);
        if (type === FPDF_PAGEOBJ_PATH) pdfium.FPDFPageObj_SetStrokeColor(obj, r, g, b, alpha);
      }
      if (edit.text !== undefined && type === FPDF_PAGEOBJ_TEXT) {
        const text = writeWide(pdfium, edit.text);
        pdfium.FPDFText_SetText(obj, text);
        pdfium.pdfium.wasmExports.free(text);
      }
    }
    for (const index of removals.sort((a, b) => b - a)) {
      const obj = pdfium.FPDFPage_GetObject(page, index);
      if (obj && pdfium.FPDFPage_RemoveObject(page, obj)) pdfium.FPDFPageObj_Destroy(obj);
    }
  } finally {
    pdfium.pdfium.wasmExports.free(scratch);
    mapper.free();
  }
}

/** A copy of the document with one page's edits written into its content stream. */
function saveEdited(pdfium: WrappedPdfiumModule, sourceId: string, pageIndex: number, edits: PageEdits): ArrayBuffer {
  const entry = documents.get(sourceId);
  if (!entry) throw new Error("Document is not open");
  const page = pdfium.FPDF_LoadPage(entry.doc, pageIndex);
  if (!page) throw new Error(`Could not load page ${pageIndex + 1}`);
  const writer = pdfium.PDFiumExt_OpenFileWriter();
  try {
    applyEdits(pdfium, page, entry.doc, pageIndex, edits);
    if (!pdfium.FPDFPage_GenerateContent(page)) throw new Error("Couldn't write the edited page");
    if (!pdfium.PDFiumExt_SaveAsCopy(entry.doc, writer)) throw new Error("Couldn't save the edited PDF");
    const size = pdfium.PDFiumExt_GetFileWriterSize(writer);
    const ptr = pdfium.pdfium.wasmExports.malloc(size);
    pdfium.PDFiumExt_GetFileWriterData(writer, ptr, size);
    const bytes = heap(pdfium).slice(ptr, ptr + size).buffer;
    pdfium.pdfium.wasmExports.free(ptr);
    return bytes;
  } finally {
    pdfium.PDFiumExt_CloseFileWriter(writer);
    pdfium.FPDF_ClosePage(page);
    // The in-memory document now holds the edited page; reopen it from the original bytes so later renders start clean.
    reopen(pdfium, sourceId);
  }
}

function reopen(pdfium: WrappedPdfiumModule, sourceId: string) {
  const entry = documents.get(sourceId);
  if (!entry) return;
  pdfium.FPDF_CloseDocument(entry.doc);
  const doc = pdfium.FPDF_LoadMemDocument(entry.dataPtr, entry.size, entry.password);
  if (doc) entry.doc = doc;
  else documents.delete(sourceId);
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
        const bitmap = await render(pdfium, request.sourceId, request.pageIndex, request.scale, request.edits);
        post({ type: "rendered", id: request.id, bitmap }, [bitmap]);
        break;
      }
      case "text": {
        const { text, boxes } = pageText(pdfium, request.sourceId, request.pageIndex);
        post({ type: "text", id: request.id, text, boxes }, [boxes.buffer]);
        break;
      }
      case "objects":
        post({ type: "objects", id: request.id, objects: listObjects(pdfium, request.sourceId, request.pageIndex) });
        break;
      case "save": {
        const bytes = saveEdited(pdfium, request.sourceId, request.pageIndex, request.edits);
        post({ type: "saved", id: request.id, bytes }, [bytes]);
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
