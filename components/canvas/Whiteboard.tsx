"use client";

import React, { useRef, useEffect, useLayoutEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { Caveat } from "next/font/google";
import { useRouter } from "next/navigation";
import { nanoid } from "nanoid";
import { toast } from "sonner";
import JSZip from "jszip";
import { PiFilePdf, PiFloppyDisk, PiFolderOpen, PiGithubLogo, PiSignature, PiImage, PiQuestion, PiSquaresFour, PiTrash, PiUsers } from "react-icons/pi";
import "./styles.css";
import { PdfEngine, pickRenderScale } from "@/lib/pdf-engine/client";
import { PDF_ERROR_PASSWORD } from "@/lib/pdf-engine/protocol";
import {
  CURSOR_FOR_HANDLE,
  FRAME_GAP,
  FRAME_PADDING,
  LABEL_HEIGHT_PX,
  NO_ADJUSTMENTS,
  cropWindowRect,
  addPageButton,
  describePageSize,
  findInsertionTarget,
  fitScale,
  frameMenuHandle,
  hitTestAddPage,
  hitTestFrameLabel,
  hitTestFrameMenu,
  hitTestFrames,
  hitTestHandles,
  layoutFrame,
  newPage,
  nextFramePosition,
  nextPageSize,
  pageCrop,
  pageDisplaySize,
  pageWorldTransform,
  rectContains,
  rotateRect,
  selectedPageIds,
  unrotateRect,
  type DocSelection,
  type FrameLayout,
  type Handle,
  type PageLayout,
  type PageRotation,
  type PdfFrame,
  type PdfPage,
  type Rect,
} from "./pdf/scene";
import { SELECTION_COLOR, drawDropHint, drawFrames, drawInsertionLine, drawPageContent, drawSelectionBox } from "./pdf/render";
import { ImageStore, isImageFile } from "./pdf/images";
import { PAGE_TEMPLATES, type PageTemplate } from "./pdf/templates";
import { findMatches, rangeRects, rangeText, type SearchHit } from "./pdf/search";
import { OBJECT_LABELS, editedObjects, hitTestObject, withObjectEdit } from "./pdf/objects";
import type { ObjectEdit, PdfObjectInfo } from "@/lib/pdf-engine/protocol";
import FindBar from "./FindBar";
import { buildPdf, renderPagePng, safeFileName, type ExportContext } from "./pdf/export";
import {
  clonePage,
  cloneFrame,
  copyName,
  findPage,
  insertPages,
  movePage,
  movePages,
  pagesInOrder,
  removePage,
  removePages,
  updatePages,
  updateFramePages,
  updatePage,
} from "./pdf/operations";
import {
  SelectionIcon,
  HandIcon,
  RectangleIcon,
  DiamondIcon,
  EllipseIcon,
  ArrowIcon,
  LineIcon,
  FreedrawIcon,
  HighlighterIcon,
  WhiteoutIcon,
  NoteIcon,
  TextIcon,
  EraserIcon,
  LockIcon,
  UnlockIcon,
  ZoomInIcon,
  ZoomOutIcon,
  MenuIcon,
  SidebarIcon,
} from "./icons";
import { NOTE_COLORS, NOTE_INK, NOTE_MIN_HEIGHT, NOTE_MIN_WIDTH, NOTE_PADDING } from "./notes";
import type { CanvasElement, ElementType, ImageElement, Point, TextElement } from "./types";
import { createElement, getElementAtPosition, updateElement } from "./elements";
import { getCornerRadius, renderElement, setImageResolver } from "./renderer";
import SignatureDialog from "./SignatureDialog";
import {
  alignElements,
  applyAffine,
  flipElement,
  getCommonBounds,
  invertAffine,
  multiplyAffine,
  normalizeElement,
  resizeElement,
  sameAffine,
  transformElement,
  translateElement,
  type Affine,
} from "./transforms";
import ShapePropertiesPanel, { type ShapeStyle } from "./ShapePropertiesPanel";
import { LINE_HEIGHT, builtinFonts, loadFontBytes, loadGoogleFont, measureText, type FontOption } from "./fonts";
import {
  PROJECT_EXTENSION,
  assetKeyForFont,
  exportProject,
  importProject,
  isProjectFile,
  loadWorkspace,
  referencedAssets,
  saveWorkspace,
  type SavedScene,
  type StoredAsset,
} from "./persistence";
import ShortcutsDialog from "./ShortcutsDialog";
import ContextMenu, { type MenuEntry } from "./ContextMenu";
import DesignSidebar, {
  CANVAS_BG_COLORS,
  canvasBgPresets,
  themedCanvasBg,
  type AlignKind,
  type DocActions,
  type DocumentInfo,
  type ExportSetting,
  type SelectionInfo,
  type ZoomAction,
} from "./DesignSidebar";

const handFont = Caveat({ subsets: ["latin"], weight: ["500"] });
const LABEL_FONT = handFont.style.fontFamily;

type Tool =
  | "selection"
  | "hand"
  | "rectangle"
  | "diamond"
  | "ellipse"
  | "arrow"
  | "line"
  | "freedraw"
  | "highlighter"
  | "whiteout"
  | "text"
  | "note"
  | "eraser";

interface WhiteboardProps {
  roomId?: string;
  theme?: "light" | "dark";
}

const TOOLS: {
  type: Tool;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement> & { size?: number }>;
  shortcut: string;
  fillable?: boolean;
}[] = [
  { type: "hand", icon: HandIcon, shortcut: "H" },
  { type: "selection", icon: SelectionIcon, shortcut: "V", fillable: true },
  { type: "rectangle", icon: RectangleIcon, shortcut: "R", fillable: true },
  { type: "diamond", icon: DiamondIcon, shortcut: "D", fillable: true },
  { type: "ellipse", icon: EllipseIcon, shortcut: "O", fillable: true },
  { type: "arrow", icon: ArrowIcon, shortcut: "A", fillable: true },
  { type: "line", icon: LineIcon, shortcut: "L", fillable: true },
  { type: "freedraw", icon: FreedrawIcon, shortcut: "P" },
  { type: "highlighter", icon: HighlighterIcon, shortcut: "M" },
  { type: "whiteout", icon: WhiteoutIcon, shortcut: "W" },
  { type: "text", icon: TextIcon, shortcut: "T" },
  { type: "note", icon: NoteIcon, shortcut: "N" },
  { type: "eraser", icon: EraserIcon, shortcut: "E" },
];

const TOOL_LABELS: Partial<Record<Tool, string>> = { highlighter: "highlighter", whiteout: "whiteout (cover content)", freedraw: "pen", note: "sticky note" };

const SHAPE_TOOLS = new Set<Tool>(["rectangle", "diamond", "ellipse", "arrow", "line", "freedraw", "highlighter"]);
const HIGHLIGHT_COLOR = "#fcc419";

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;
const GITHUB_URL = "https://github.com/Ashutoshx7/hellyeahpdf";
/** Written to the system clipboard on copy so paste knows to use the in-app clipboard. */
const CLIPBOARD_MARKER = "hellyeahpdf/clipboard";
/** Screen pixels a page must travel before a press becomes a drag. */
const DRAG_THRESHOLD = 4;
const MIN_CROP = 16;
const MIN_PAGE_SCALE = 0.1;
const MAX_PAGE_SCALE = 8;

const DEFAULT_STYLE: ShapeStyle = {
  strokeColor: "#ffffff",
  backgroundColor: "transparent",
  strokeWidth: 2,
  strokeStyle: "solid",
  sloppiness: "artist",
  edgeStyle: "round",
  opacity: 100,
  fontFamily: LABEL_FONT,
  fontSize: 20,
  textAlign: "left",
  noteColor: NOTE_COLORS[0],
};

const ELEMENT_LABELS: Record<ElementType, string> = {
  selection: "Selection",
  rectangle: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  arrow: "Arrow",
  freedraw: "Drawing",
  text: "Text",
  image: "Image",
};

type Snapshot = { elements: CanvasElement[]; frames: PdfFrame[] };

type Clipboard =
  | { kind: "elements"; elements: CanvasElement[] }
  | { kind: "pages"; pages: PdfPage[]; name: string }
  | { kind: "frame"; frame: PdfFrame };

type ContextMenuKind = "page" | "frame" | "elements" | "canvas" | "add-page";

type Interaction =
  | { type: "elements-move"; ids: Set<string>; last: Point }
  /** Scales selected drawings by dragging a handle of their box; `proportional` keeps the aspect ratio. */
  | { type: "elements-resize"; handle: Handle; start: CanvasElement[]; proportional: boolean }
  | { type: "frame-drag"; frameId: string; last: Point; elementIds: Set<string> }
  | { type: "page-press"; pageId: string; start: Point; offset: Point; group: string[] }
  | { type: "page-resize"; pageId: string; handle: Handle; startScale: number; center: Point; half: { w: number; h: number } }
  | { type: "crop"; pageId: string; handle: Handle | null; start: Point; startCrop: Rect }
  /** Dragging a PDF object in object mode; the offset is previewed until release. */
  | { type: "object-move"; pageId: string; index: number; start: Point; delta: { dx: number; dy: number } | null };

/** Converts a canvas-space vector to the page's source space (undoing its rotation and scale). */
function worldToSourceDelta(pl: PageLayout, dx: number, dy: number) {
  const inv = invertAffine(pageWorldTransform(pl));
  const a = applyAffine(inv, { x: 0, y: 0 });
  const b = applyAffine(inv, { x: dx, y: dy });
  return { dx: b.x - a.x, dy: b.y - a.y };
}

interface PageDrag {
  pageId: string;
  point: Point;
  offset: Point;
  /** Every page being dragged (the pressed one plus the rest of a multi-selection). */
  group: string[];
  /** Alt held: drop copies instead of moving. */
  copy: boolean;
}

const clampZoom = (z: number) => Math.min(Math.max(z, MIN_ZOOM), MAX_ZOOM);
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);

const isPdfFile = (file: File) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
const fileStem = (name: string) => name.replace(/\.[^.]+$/, "") || name;

const isEditableTarget = (target: EventTarget | null) =>
  target instanceof HTMLInputElement ||
  target instanceof HTMLTextAreaElement ||
  target instanceof HTMLSelectElement ||
  (target instanceof HTMLElement && target.isContentEditable);

const elementBounds = (element: CanvasElement) => getCommonBounds([element]);
const rectsIntersect = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

function boundsOf(boxes: Rect[]): Rect | null {
  if (boxes.length === 0) return null;
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  const maxY = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

const frameBoxWithLabel = (layout: FrameLayout, zoom: number): Rect => ({
  x: layout.box.x,
  y: layout.box.y - LABEL_HEIGHT_PX / zoom,
  width: layout.box.width,
  height: layout.box.height + LABEL_HEIGHT_PX / zoom,
});

/** Bytes for every asset the scene references, except ids in `skip` (already stored). */
function collectAssets(
  scene: SavedScene,
  engine: PdfEngine | null,
  images: ImageStore | null,
  fontBytes: Map<string, ArrayBuffer>,
  skip?: Set<string>
) {
  const assets = new Map<string, StoredAsset>();
  for (const id of referencedAssets(scene)) {
    if (skip?.has(id)) continue;
    const font = scene.fonts.find((f) => assetKeyForFont(f.family) === id);
    if (font) {
      const bytes = fontBytes.get(font.family);
      if (bytes) assets.set(id, { kind: "font", bytes, family: font.family, label: font.label });
      continue;
    }
    const pdf = engine?.getSourceBytes(id);
    if (pdf) {
      assets.set(id, { kind: "pdf", bytes: pdf });
      continue;
    }
    const image = images?.get(id);
    if (image) assets.set(id, { kind: "image", bytes: image.bytes, mime: image.mime });
  }
  return assets;
}

const NO_TRANSFORM: Affine = [NaN, NaN, NaN, NaN, NaN, NaN];

/** Axis-aligned bounds of `rect` after `m` (exact for page transforms, which only turn in quarter steps). */
function transformRect(m: Affine, rect: Rect): Rect {
  const a = applyAffine(m, { x: rect.x, y: rect.y });
  const b = applyAffine(m, { x: rect.x + rect.width, y: rect.y + rect.height });
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
}

/** The resize box around selected drawings: their common bounds plus a few screen pixels of breathing room. */
function elementSelectionRect(selected: CanvasElement[], zoom: number): Rect | null {
  if (selected.length === 0) return null;
  const b = getCommonBounds(selected);
  const pad = 4 / zoom;
  return { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad * 2 };
}

/** Moves annotations along with their pages; ones whose page is gone are removed with it. */
function followPages(elements: CanvasElement[], transforms: Map<string, Affine>) {
  return elements.flatMap((el) => {
    if (!el.pageId) return [el];
    const now = transforms.get(el.pageId);
    if (!now) return [];
    if (!el.anchor) return [{ ...el, anchor: now }];
    if (sameAffine(el.anchor, now)) return [el];
    return [{ ...transformElement(el, multiplyAffine(now, invertAffine(el.anchor))), anchor: now }];
  });
}

function contentBounds(elements: CanvasElement[], layouts: FrameLayout[], zoom: number) {
  const boxes = layouts.map((l) => frameBoxWithLabel(l, zoom));
  if (elements.length > 0) boxes.push(getCommonBounds(elements));
  return boundsOf(boxes);
}

const toDegrees = (radians: number) => ((Math.round((radians * 180) / Math.PI) % 360) + 360) % 360;

function styleFromElement(element: CanvasElement, current: ShapeStyle): ShapeStyle {
  const width = element.strokeWidth === 1 || element.strokeWidth === 4 ? element.strokeWidth : 2;
  return {
    strokeColor: element.strokeColor,
    backgroundColor: element.fillColor,
    strokeWidth: width,
    strokeStyle: element.strokeStyle,
    sloppiness: element.sloppiness,
    edgeStyle: element.type === "rectangle" ? element.edgeStyle : DEFAULT_STYLE.edgeStyle,
    opacity: Math.round(element.opacity * 100),
    fontFamily: element.type === "text" ? element.fontFamily : current.fontFamily,
    fontSize: element.type === "text" ? element.fontSize : current.fontSize,
    textAlign: element.type === "text" ? element.textAlign : current.textAlign,
    noteColor: element.type === "text" && element.note ? element.fillColor : current.noteColor,
  };
}

const DARK_INK = "#1e1e1e";
const themeInk = (theme: "light" | "dark") => (theme === "light" ? DARK_INK : DEFAULT_STYLE.strokeColor);

/** Default ink drawn off the pages reads on either canvas: white on dark, near-black on light. */
function themedInk(element: CanvasElement, theme: "light" | "dark"): CanvasElement {
  const other = theme === "light" ? DEFAULT_STYLE.strokeColor : DARK_INK;
  return element.strokeColor === other ? { ...element, strokeColor: themeInk(theme) } : element;
}

/** Re-measures a text element after its text or font changed; sticky notes keep a minimum paper size. */
function fitText(element: TextElement): TextElement {
  const size = measureText(element.text, element.fontSize, element.fontFamily);
  if (element.note) {
    return {
      ...element,
      width: Math.max(size.width + NOTE_PADDING * 2, NOTE_MIN_WIDTH),
      height: Math.max(size.height + NOTE_PADDING * 2, NOTE_MIN_HEIGHT),
    };
  }
  return { ...element, width: size.width, height: size.height };
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const pdfBlob = (bytes: Uint8Array) => new Blob([bytes as BlobPart], { type: "application/pdf" });

function uniqueNames(names: string[], extension: string) {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const base = safeFileName(name);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? `${base}.${extension}` : `${base} (${count + 1}).${extension}`;
  });
}

async function exportElementsAsImages(elements: CanvasElement[], settings: ExportSetting[], name: string, background: string) {
  const bounds = getCommonBounds(elements);
  const padding = 16;
  for (const setting of settings) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil((bounds.width + padding * 2) * setting.scale));
    canvas.height = Math.max(1, Math.ceil((bounds.height + padding * 2) * setting.scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;
    if (setting.format === "jpg") {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.scale(setting.scale, setting.scale);
    ctx.translate(padding - bounds.x, padding - bounds.y);
    elements.forEach((el) => renderElement(ctx, el, false));

    const mime = setting.format === "jpg" ? "image/jpeg" : "image/png";
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.92));
    if (blob) {
      const suffix = setting.scale === 1 ? "" : `@${setting.scale}x`;
      downloadBlob(blob, `${name}${suffix}.${setting.format}`);
    }
  }
}

/** Applies a crop-handle drag (in canvas units) to a page, starting from `startCrop` in rotated display points. */
function cropPage(page: PdfPage, startCrop: Rect, handle: Handle | null, dx: number, dy: number): PdfPage {
  const du = dx / page.scale;
  const dv = dy / page.scale;
  const swap = page.rotation % 180 !== 0;
  const fullW = swap ? page.height : page.width;
  const fullH = swap ? page.width : page.height;
  let { x, y, width, height } = startCrop;
  if (!handle) {
    x = clamp(x + du, 0, fullW - width);
    y = clamp(y + dv, 0, fullH - height);
  } else {
    if (handle.hx === -1) {
      const nx = clamp(x + du, 0, x + width - MIN_CROP);
      width += x - nx;
      x = nx;
    } else if (handle.hx === 1) {
      width = clamp(width + du, MIN_CROP, fullW - x);
    }
    if (handle.vy === -1) {
      const ny = clamp(y + dv, 0, y + height - MIN_CROP);
      height += y - ny;
      y = ny;
    } else if (handle.vy === 1) {
      height = clamp(height + dv, MIN_CROP, fullH - y);
    }
  }
  const crop = unrotateRect({ x, y, width, height }, page.width, page.height, page.rotation);
  const whole = crop.x < 0.5 && crop.y < 0.5 && crop.width > page.width - 0.5 && crop.height > page.height - 0.5;
  return { ...page, crop: whole ? undefined : crop };
}

const displayCrop = (page: PdfPage) => rotateRect(pageCrop(page), page.width, page.height, page.rotation);

const rotatePage = (page: PdfPage, delta: 90 | -90): PdfPage => ({
  ...page,
  rotation: ((((page.rotation + delta) % 360) + 360) % 360) as PageRotation,
});

export default function Whiteboard({ roomId, theme = "dark" }: WhiteboardProps) {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [elements, setElements] = useState<CanvasElement[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeTool, setActiveTool] = useState<Tool>("selection");
  const [isLocked, setIsLocked] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [scrollX, setScrollX] = useState(0);
  const [scrollY, setScrollY] = useState(0);

  const [style, setStyle] = useState<ShapeStyle>(DEFAULT_STYLE);
  const [canvasBgColor, setCanvasBgColor] = useState(CANVAS_BG_COLORS[0]);
  const shownBg = themedCanvasBg(canvasBgColor, theme);

  // The default ink is white on the dark canvas and near-black on the light one; switch it with the theme.
  const [inkTheme, setInkTheme] = useState<"light" | "dark">("dark");
  if (inkTheme !== theme) {
    setInkTheme(theme);
    if (style.strokeColor === themeInk(inkTheme)) setStyle((s) => ({ ...s, strokeColor: themeInk(theme) }));
  }
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [signatureOpen, setSignatureOpen] = useState(false);
  /** Ctrl+F: `focus` bumps on every press so the field refocuses. */
  const [find, setFind] = useState({ open: false, query: "", focus: 0 });
  /** `reveal` asks the next render to scroll to the first hit (a new query just finished). */
  const [findResult, setFindResult] = useState<{ query: string; hits: SearchHit[]; reveal: boolean } | null>(null);
  const [findIndex, setFindIndex] = useState(0);
  /** Object mode: editing the PDF content of one page (double-click it). */
  const [rawObjectMode, setObjectMode] = useState<{ pageId: string; selected: number | null } | null>(null);
  const [pageObjects, setPageObjects] = useState<{ key: string; objects: PdfObjectInfo[] } | null>(null);
  const [hoverObject, setHoverObject] = useState<number | null>(null);
  /** Offset of the object being dragged, in page source points. */
  const [objectDrag, setObjectDrag] = useState<{ dx: number; dy: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; kind: ContextMenuKind } | null>(null);

  const [isDrawing, setIsDrawing] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [currentElement, setCurrentElement] = useState<CanvasElement | null>(null);
  const [startPoint, setStartPoint] = useState<Point | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number } | null>(null);

  const [frames, setFrames] = useState<PdfFrame[]>([]);
  const [rawDocSelection, setDocSelection] = useState<DocSelection>(null);
  const [rawCropPageId, setCropPageId] = useState<string | null>(null);
  /** Crop mode entered with Ctrl+drag ends when the drag does. */
  const [cropTemporary, setCropTemporary] = useState(false);
  const [pageDrag, setPageDrag] = useState<PageDrag | null>(null);
  const [fileDrag, setFileDrag] = useState<{ point: Point; count: number } | null>(null);
  const [editingFrameId, setEditingFrameId] = useState<string | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string | null>(null);
  const [hoverAddPageFrameId, setHoverAddPageFrameId] = useState<string | null>(null);
  /** Text being typed in place; for existing text the element is hidden on the canvas meanwhile. */
  const [textEdit, setTextEdit] = useState<{ element: TextElement; isNew: boolean } | null>(null);
  const [fonts, setFonts] = useState<FontOption[]>(() => builtinFonts(LABEL_FONT));
  const fontBytesRef = useRef(new Map<string, ArrayBuffer>());
  const [, setRenderTick] = useState(0);

  const engineRef = useRef<PdfEngine | null>(null);
  const imagesRef = useRef<ImageStore | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const interactionRef = useRef<Interaction | null>(null);
  const clipboardRef = useRef<Clipboard | null>(null);
  const revealedQueryRef = useRef("");
  const historyRef = useRef({
    past: [] as Snapshot[],
    future: [] as Snapshot[],
    current: { elements: [], frames: [] } as Snapshot,
    lastAt: 0,
    restoring: false,
  });

  // Selections can point at things that no longer exist (after undo, delete, moves); resolve them against the frames.
  const docSelection = useMemo<DocSelection>(() => {
    if (!rawDocSelection) return null;
    if (rawDocSelection.kind === "frame") return frames.some((f) => f.id === rawDocSelection.frameId) ? rawDocSelection : null;
    const found = findPage(frames, rawDocSelection.pageId);
    if (!found) return null;
    const more = rawDocSelection.more?.filter((id) => id !== rawDocSelection.pageId && findPage(frames, id));
    const sameMore = more?.length === rawDocSelection.more?.length;
    if (found.frame.id === rawDocSelection.frameId && sameMore) return rawDocSelection;
    return { ...rawDocSelection, frameId: found.frame.id, more: more?.length ? more : undefined };
  }, [rawDocSelection, frames]);
  const cropPageId = rawCropPageId && findPage(frames, rawCropPageId) ? rawCropPageId : null;

  const layouts = useMemo(() => frames.map((f) => layoutFrame(f, cropPageId)), [frames, cropPageId]);

  const pageTransforms = useMemo(() => {
    const map = new Map<string, Affine>();
    for (const layout of layouts) for (const pl of layout.pages) map.set(pl.page.id, pageWorldTransform(pl));
    return map;
  }, [layouts]);

  // Annotations follow their page. This adjusts state during render (not in an effect) so the page change and
  // the annotation change land in one commit, and undo treats them as one step.
  const annotationsDrifted = useMemo(
    () => elements.some((el) => el.pageId && !sameAffine(el.anchor, pageTransforms.get(el.pageId) ?? NO_TRANSFORM)),
    [elements, pageTransforms]
  );
  if (annotationsDrifted) setElements((prev) => followPages(prev, pageTransforms));

  /** Copies annotations from original pages onto their copies; they keep the original's anchor and get moved onto the copy. */
  const cloneAnnotations = (originalToCopy: Map<string, string>) => {
    if (originalToCopy.size === 0) return;
    setElements((prev) => [
      ...prev,
      ...prev.flatMap((el) => (el.pageId && originalToCopy.has(el.pageId) ? [{ ...el, id: nanoid(), pageId: originalToCopy.get(el.pageId) }] : [])),
    ]);
  };

  /** Attaches an element to the page under its center, or detaches it when it's off every page. */
  const attachToPage = (element: CanvasElement): CanvasElement => {
    const bounds = elementBounds(element);
    const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    let hit: string | null = null;
    for (const layout of layouts) for (const pl of layout.pages) if (rectContains(pl.rect, center)) hit = pl.page.id;
    if (hit) return { ...element, pageId: hit, anchor: pageTransforms.get(hit) };
    if (!element.pageId) return element;
    const detached = { ...element };
    delete detached.pageId;
    delete detached.anchor;
    return detached;
  };
  const selectedElements = useMemo(() => elements.filter((el) => selectedIds.has(el.id)), [elements, selectedIds]);

  /** Autosave starts only after the saved workspace has been restored, so an empty first render can't overwrite it. */
  const persistReadyRef = useRef(false);
  const savedAssetsRef = useRef(new Set<string>());
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const pendingFitRef = useRef(false);

  const applyProject = useCallback(
    async (engine: PdfEngine, images: ImageStore, { scene, assets }: { scene: SavedScene; assets: Map<string, StoredAsset> }) => {
      let missing = 0;
      for (const [id, asset] of assets) {
        try {
          if (asset.kind === "pdf") await engine.open(asset.bytes);
          else if (asset.kind === "image") await images.restore(id, asset.bytes, asset.mime);
          else fontBytesRef.current.set((await loadFontBytes(asset.label, asset.bytes)).family, asset.bytes);
        } catch {
          missing++;
        }
      }
      missing += referencedAssets(scene).size - assets.size;
      for (const font of scene.fonts) if (font.source === "google") void loadGoogleFont(font.label).catch(() => {});

      const history = historyRef.current;
      history.past = [];
      history.future = [];
      history.current = { elements: scene.elements, frames: scene.frames };
      history.restoring = true;
      setFonts([...builtinFonts(LABEL_FONT), ...scene.fonts]);
      setElements(scene.elements);
      setFrames(scene.frames);
      setCanvasBgColor(scene.canvasBgColor);
      setSelectedIds(new Set());
      setDocSelection(null);
      setCropPageId(null);
      pendingFitRef.current = true;
      return { missing };
    },
    []
  );

  useEffect(() => {
    const engine = new PdfEngine();
    const images = new ImageStore();
    engineRef.current = engine;
    imagesRef.current = images;
    const unsubscribe = engine.subscribe(() => setRenderTick((t) => t + 1));
    setImageResolver((id) => images.get(id)?.bitmap ?? null);
    const onFontsLoaded = () => setRenderTick((t) => t + 1);
    document.fonts.addEventListener("loadingdone", onFontsLoaded);
    void document.fonts.load(`20px ${LABEL_FONT}`).then(onFontsLoaded);

    let cancelled = false;
    loadWorkspace()
      .then(async (saved) => {
        if (cancelled || !saved) return;
        savedAssetsRef.current = new Set(saved.assets.keys());
        const { missing } = await applyProject(engine, images, saved);
        if (missing > 0) toast.error("Some files couldn't be restored", { description: "Their pages show as blank." });
      })
      .catch(() => toast.error("Couldn't restore your last session", { description: "Browser storage isn't available." }))
      .finally(() => {
        if (!cancelled) persistReadyRef.current = true;
      });

    return () => {
      cancelled = true;
      persistReadyRef.current = false;
      document.fonts.removeEventListener("loadingdone", onFontsLoaded);
      unsubscribe();
      engine.dispose();
      images.dispose();
      engineRef.current = null;
      imagesRef.current = null;
    };
  }, [applyProject]);

  // Start with the world origin in the middle of the view.
  const centeredRef = useRef(false);
  useEffect(() => {
    if (!canvasSize || centeredRef.current) return;
    centeredRef.current = true;
    setScrollX(canvasSize.width / 2);
    setScrollY(canvasSize.height / 2);
  }, [canvasSize]);

  // Undo history: one entry per finished interaction; rapid changes (sliders, scrubbing) merge.
  useEffect(() => {
    if (isDrawing) return;
    const history = historyRef.current;
    if (history.restoring) {
      history.restoring = false;
      history.current = { elements, frames };
      return;
    }
    if (history.current.elements === elements && history.current.frames === frames) return;
    const now = performance.now();
    if (now - history.lastAt > 500 || history.past.length === 0) {
      history.past.push(history.current);
      if (history.past.length > 200) history.past.shift();
    }
    history.current = { elements, frames };
    history.future = [];
    history.lastAt = now;
  }, [elements, frames, isDrawing]);

  const restore = (snapshot: Snapshot) => {
    const history = historyRef.current;
    history.restoring = snapshot.elements !== elements || snapshot.frames !== frames;
    history.current = snapshot;
    setElements(snapshot.elements);
    setFrames(snapshot.frames);
    setSelectedIds(new Set());
    setCropPageId(null);
  };

  const undo = () => {
    const history = historyRef.current;
    const previous = history.past.pop();
    if (!previous) return;
    history.future.push(history.current);
    restore(previous);
  };

  const redo = () => {
    const history = historyRef.current;
    const next = history.future.pop();
    if (!next) return;
    history.past.push(history.current);
    restore(next);
  };

  const updateSelected = useCallback(
    (update: (element: CanvasElement) => CanvasElement) => {
      setElements((prev) => prev.map((el) => (selectedIds.has(el.id) ? update(el) : el)));
    },
    [selectedIds]
  );

  const handleStyleChange = useCallback(
    (updates: Partial<ShapeStyle>) => {
      setStyle((prev) => ({ ...prev, ...updates }));
      const { backgroundColor, opacity, edgeStyle, fontFamily, fontSize, textAlign, noteColor, ...rest } = updates;
      const shared: Partial<CanvasElement> = { ...rest };
      if (backgroundColor !== undefined) shared.fillColor = backgroundColor;
      if (opacity !== undefined) shared.opacity = opacity / 100;
      const textUpdates: Partial<TextElement> = {};
      if (fontFamily !== undefined) textUpdates.fontFamily = fontFamily;
      if (fontSize !== undefined) textUpdates.fontSize = fontSize;
      if (textAlign !== undefined) textUpdates.textAlign = textAlign;
      const touchesText = Object.keys(textUpdates).length > 0;

      const paper = (element: CanvasElement) => (noteColor !== undefined && element.type === "text" && element.note ? { fillColor: noteColor } : {});

      setTextEdit((edit) => (edit ? { ...edit, element: fitText({ ...edit.element, ...shared, ...textUpdates, ...paper(edit.element) } as TextElement) } : edit));
      updateSelected((element) => {
        const updated = { ...element, ...shared, ...paper(element) } as CanvasElement;
        if (updated.type === "rectangle" && edgeStyle !== undefined) {
          return { ...updated, edgeStyle, cornerRadius: undefined };
        }
        if (updated.type === "text" && touchesText) return fitText({ ...updated, ...textUpdates });
        return updated;
      });
    },
    [updateSelected]
  );

  const addFont = useCallback((font: FontOption & { bytes?: ArrayBuffer }) => {
    if (font.bytes) fontBytesRef.current.set(font.family, font.bytes);
    setFonts((prev) => (prev.some((f) => f.family === font.family) ? prev : [...prev, { family: font.family, label: font.label, source: font.source }]));
  }, []);

  const startTextEdit = (element: TextElement, isNew: boolean) => {
    setSelectedIds(new Set());
    setDocSelection(null);
    setStyle((current) => styleFromElement(element, current));
    setTextEdit({ element, isNew });
  };

  const commitTextEdit = () => {
    if (!textEdit) return;
    const { element, isNew } = textEdit;
    setTextEdit(null);
    const text = element.text.replace(/\s+$/, "");
    if (!text.trim()) {
      if (!isNew) setElements((prev) => prev.filter((el) => el.id !== element.id));
      return;
    }
    const finished = attachToPage(fitText({ ...element, text }));
    setElements((prev) => (isNew ? [...prev, finished] : prev.map((el) => (el.id === finished.id ? finished : el))));
    setSelectedIds(new Set([finished.id]));
    if (!isLocked) setActiveTool("selection");
  };

  const newTextElement = (at: Point, text = ""): TextElement => {
    const base = createElement("text", at.x, at.y, {
      strokeColor: style.strokeColor,
      opacity: style.opacity / 100,
    }) as TextElement;
    return fitText({ ...base, text, fontFamily: style.fontFamily, fontSize: style.fontSize, textAlign: style.textAlign });
  };

  /** A sticky note centred on `at`. */
  const newNote = (at: Point): TextElement => {
    const note = fitText({ ...newTextElement(at), note: true, fillColor: style.noteColor, strokeColor: NOTE_INK, opacity: 1 });
    return { ...note, x: at.x - note.width / 2, y: at.y - note.height / 2 };
  };

  const viewWidth = canvasSize?.width ?? 800;
  const viewHeight = canvasSize?.height ?? 600;
  const viewport: Rect = { x: -scrollX, y: -scrollY, width: viewWidth / zoom, height: viewHeight / zoom };

  const findQuery = find.query.trim();
  const findCurrent = find.open && !!findQuery && findResult?.query === findQuery;
  const findHits = findCurrent ? findResult.hits : [];
  const findCount = !find.open || !findQuery ? 0 : findCurrent ? findHits.length : null;
  const findActive = Math.min(findIndex, Math.max(0, findHits.length - 1));

  const objectModePage = rawObjectMode ? findPage(frames, rawObjectMode.pageId) : null;
  const objectContent = objectModePage?.page.content.type === "pdf" ? objectModePage.page.content : null;
  const objectMode = objectContent ? rawObjectMode : null;
  const objectModeLayout = objectMode ? (layouts.flatMap((l) => l.pages).find((pl) => pl.page.id === objectMode.pageId) ?? null) : null;
  const objectSourceKey = objectContent ? `${objectContent.sourceId}:${objectContent.pageIndex}` : null;
  const loadedObjects = objectSourceKey && pageObjects?.key === objectSourceKey ? pageObjects.objects : null;
  const objectEdits = objectModePage?.page.edits;
  const shownObjects = useMemo(() => (loadedObjects ? editedObjects(loadedObjects, objectEdits) : []), [loadedObjects, objectEdits]);
  const selectedObject = objectMode?.selected != null ? (shownObjects.find((o) => o.index === objectMode.selected) ?? null) : null;

  const zoomAround = useCallback(
    (nextZoom: number, anchor?: Point) => {
      const target = clampZoom(nextZoom);
      const ax = anchor?.x ?? viewWidth / 2;
      const ay = anchor?.y ?? viewHeight / 2;
      setScrollX((sx) => sx + ax / target - ax / zoom);
      setScrollY((sy) => sy + ay / target - ay / zoom);
      setZoom(target);
    },
    [viewWidth, viewHeight, zoom]
  );

  const zoomToBounds = useCallback(
    (bounds: Rect, maxZoom = 1) => {
      const padding = 80;
      const target = clampZoom(
        Math.min(
          (viewWidth - padding * 2) / Math.max(bounds.width, 1),
          (viewHeight - padding * 2) / Math.max(bounds.height, 1),
          maxZoom
        )
      );
      setZoom(target);
      setScrollX(viewWidth / target / 2 - (bounds.x + bounds.width / 2));
      setScrollY(viewHeight / target / 2 - (bounds.y + bounds.height / 2));
    },
    [viewWidth, viewHeight]
  );

  const zoomToFit = useCallback(() => {
    const bounds = contentBounds(elements, layouts, zoom);
    if (!bounds) {
      setZoom(1);
      setScrollX(viewWidth / 2);
      setScrollY(viewHeight / 2);
      return;
    }
    zoomToBounds(bounds);
  }, [elements, layouts, zoom, viewWidth, viewHeight, zoomToBounds]);

  // Ctrl+F searches the text of every PDF page on the canvas, in document order.
  useEffect(() => {
    const engine = engineRef.current;
    const query = find.query.trim();
    if (!find.open || !query || !engine) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const hits: SearchHit[] = [];
      for (const frame of frames) {
        for (const page of frame.pages) {
          if (page.content.type !== "pdf") continue;
          let text;
          try {
            text = await engine.getText(page.content.sourceId, page.content.pageIndex);
          } catch {
            continue;
          }
          if (cancelled) return;
          for (const [start, end] of findMatches(text, query)) {
            hits.push({ frameId: frame.id, pageId: page.id, rects: rangeRects(text, start, end), text: rangeText(text, start, end) });
          }
        }
      }
      if (cancelled) return;
      const isNewQuery = revealedQueryRef.current !== query;
      revealedQueryRef.current = query;
      setFindResult({ query, hits, reveal: isNewQuery && hits.length > 0 });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [find.open, find.query, frames]);

  const objectSourceId = objectContent?.sourceId ?? null;
  const objectPageIndex = objectContent?.pageIndex ?? -1;
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !objectSourceId) return;
    let cancelled = false;
    engine
      .getObjects(objectSourceId, objectPageIndex)
      .then((objects) => {
        if (!cancelled) setPageObjects({ key: `${objectSourceId}:${objectPageIndex}`, objects });
      })
      .catch(() => {
        if (cancelled) return;
        toast.error("Couldn't read this page's objects");
        setObjectMode(null);
      });
    return () => {
      cancelled = true;
    };
  }, [objectSourceId, objectPageIndex]);

  // Restored or opened projects land framed in view.
  useEffect(() => {
    if (!pendingFitRef.current || !canvasSize) return;
    pendingFitRef.current = false;
    zoomToFit();
  }, [zoomToFit, canvasSize]);

  const sceneSnapshot = (): SavedScene => ({
    version: 1,
    frames,
    elements,
    canvasBgColor,
    fonts: fonts.filter((f) => f.source !== "builtin"),
  });

  // Autosave to IndexedDB. Saves run one at a time; file bytes are written once and pruned when unused.
  useEffect(() => {
    if (!persistReadyRef.current || isDrawing) return;
    const scene: SavedScene = { version: 1, frames, elements, canvasBgColor, fonts: fonts.filter((f) => f.source !== "builtin") };
    const timer = window.setTimeout(() => {
      saveChainRef.current = saveChainRef.current.then(async () => {
        const stored = savedAssetsRef.current;
        const added = collectAssets(scene, engineRef.current, imagesRef.current, fontBytesRef.current, stored);
        try {
          await saveWorkspace(scene, added);
          savedAssetsRef.current = new Set([...referencedAssets(scene)].filter((id) => stored.has(id) || added.has(id)));
        } catch {
          toast.error("Couldn't autosave", { id: "autosave", description: "Browser storage may be full. Save a project file with Ctrl+S." });
        }
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [frames, elements, canvasBgColor, fonts, isDrawing]);

  const saveProjectFile = async () => {
    const scene = sceneSnapshot();
    if (scene.frames.length === 0 && scene.elements.length === 0) {
      toast("Nothing to save yet");
      return;
    }
    const blob = await exportProject(scene, collectAssets(scene, engineRef.current, imagesRef.current, fontBytesRef.current));
    downloadBlob(blob, `${safeFileName(scene.frames[0]?.name ?? "Untitled")}${PROJECT_EXTENSION}`);
    toast.success("Saved project file", { description: "Open it with Ctrl+O to keep editing, on any device." });
  };

  const openProjectFile = async (file: File) => {
    const engine = engineRef.current;
    const images = imagesRef.current;
    if (!engine || !images) return;
    if ((frames.length > 0 || elements.length > 0) && !window.confirm(`Replace the current canvas with ${file.name}?`)) return;
    const loadingToast = toast.loading(`Opening ${file.name}…`);
    try {
      const { missing } = await applyProject(engine, images, await importProject(file));
      toast.success(`Opened ${file.name}`, missing > 0 ? { description: `${missing} embedded files couldn't be loaded.` } : undefined);
    } catch (error) {
      toast.error(`Couldn't open ${file.name}`, { description: error instanceof Error ? error.message : undefined });
    } finally {
      toast.dismiss(loadingToast);
    }
  };

  const selectionBounds = (): Rect | null => {
    if (selectedElements.length > 0) return getCommonBounds(selectedElements);
    if (!docSelection) return null;
    const layout = layouts.find((l) => l.frame.id === docSelection.frameId);
    if (!layout) return null;
    if (docSelection.kind === "frame") return frameBoxWithLabel(layout, zoom);
    return layout.pages.find((p) => p.page.id === docSelection.pageId)?.rect ?? null;
  };

  /**
   * Opens PDFs and images. Drops land where the cursor is: into the frame under it (at the insertion line)
   * or as new frames at that spot. Picker and paste go into the selected frame, or to the right of everything.
   */
  const importFiles = async (files: File[], placement: { point?: Point; target?: { frameId: string; index: number } } = {}) => {
    const engine = engineRef.current;
    const images = imagesRef.current;
    if (!engine || !images) return;
    const project = files.find(isProjectFile);
    if (project) {
      await openProjectFile(project);
      return;
    }
    const usable = files.filter((f) => isPdfFile(f) || isImageFile(f));
    const skipped = files.length - usable.length;
    if (skipped > 0) toast(`Skipped ${skipped} unsupported ${skipped === 1 ? "file" : "files"}`, { description: "Drop PDFs or PNG, JPG, WebP images." });
    if (usable.length === 0) return;

    const loadingToast = usable.length > 1 || usable.some(isPdfFile) ? toast.loading(`Opening ${usable.length} ${usable.length === 1 ? "file" : "files"}…`) : null;
    const groups: { name: string; pages: PdfPage[] }[] = [];
    let imageGroup: { name: string; pages: PdfPage[] } | null = null;
    for (const file of usable) {
      try {
        if (isPdfFile(file)) {
          const opened = await engine.open(await file.arrayBuffer());
          groups.push({
            name: fileStem(file.name),
            pages: opened.pages.map((size, pageIndex) =>
              newPage({ type: "pdf", sourceId: opened.sourceId, pageIndex }, size.width, size.height, nanoid())
            ),
          });
        } else {
          const image = await images.add(file);
          const page = newPage({ type: "image", imageId: image.id }, image.width, image.height, nanoid());
          if (!imageGroup) {
            imageGroup = { name: fileStem(file.name), pages: [] };
            groups.push(imageGroup);
          } else {
            imageGroup.name = "Images";
          }
          imageGroup.pages.push(page);
        }
      } catch (error) {
        const code = (error as { code?: number }).code;
        toast.error(`Couldn't open ${file.name}`, {
          description:
            code === PDF_ERROR_PASSWORD
              ? "It's password-protected. Unlocking isn't supported yet."
              : isPdfFile(file)
                ? "The file looks damaged or isn't a PDF."
                : "The image couldn't be decoded.",
        });
      }
    }
    if (loadingToast !== null) toast.dismiss(loadingToast);
    if (groups.length === 0) return;
    const pageCount = groups.reduce((sum, g) => sum + g.pages.length, 0);
    const pagesLabel = `${pageCount} ${pageCount === 1 ? "page" : "pages"}`;

    let target = placement.target;
    if (!target && !placement.point && docSelection) {
      const frame = frames.find((f) => f.id === docSelection.frameId);
      if (frame) {
        const index = docSelection.kind === "page" ? frame.pages.findIndex((p) => p.id === docSelection.pageId) + 1 : frame.pages.length;
        target = { frameId: frame.id, index };
      }
    }
    if (target && frames.some((f) => f.id === target.frameId)) {
      const frameName = frames.find((f) => f.id === target.frameId)?.name;
      const pages = groups.flatMap((g) => g.pages);
      setFrames((prev) => insertPages(prev, target.frameId, target.index, pages));
      setSelectedIds(new Set());
      setDocSelection({ kind: "page", frameId: target.frameId, pageId: pages[0].id });
      toast.success(`Added ${pagesLabel} to ${frameName}`);
      return;
    }

    const added: PdfFrame[] = [];
    let placed = layouts;
    let cursor = placement.point ? { x: placement.point.x, y: placement.point.y - 24 / zoom } : null;
    for (const group of groups) {
      const frame: PdfFrame = { id: nanoid(), name: group.name, x: 0, y: 0, pages: group.pages };
      const width = layoutFrame(frame).box.width;
      const position = cursor ? { x: added.length === 0 ? cursor.x - width / 2 : cursor.x, y: cursor.y } : nextFramePosition(placed);
      frame.x = position.x;
      frame.y = position.y;
      if (cursor) cursor = { x: position.x + width + FRAME_GAP, y: cursor.y };
      added.push(frame);
      placed = [...placed, layoutFrame(frame)];
    }
    const wasEmpty = frames.length === 0 && elements.length === 0;
    setFrames((prev) => [...prev, ...added]);
    setSelectedIds(new Set());
    setDocSelection({ kind: "frame", frameId: added[added.length - 1].id });
    toast.success(added.length === 1 ? `Added ${added[0].name} · ${pagesLabel}` : `Added ${added.length} PDFs · ${pagesLabel}`);

    const newBounds = boundsOf(added.map((f) => frameBoxWithLabel(layoutFrame(f), zoom)));
    if (newBounds && (wasEmpty || !placement.point)) zoomToBounds(newBounds);
  };

  const openFilePicker = useCallback(() => fileInputRef.current?.click(), []);

  const handleZoomAction = useCallback(
    (action: ZoomAction) => {
      if (action === "in") zoomAround(zoom * 1.2);
      else if (action === "out") zoomAround(zoom / 1.2);
      else if (action === "reset") zoomAround(1);
      else zoomToFit();
    },
    [zoom, zoomAround, zoomToFit]
  );

  useEffect(() => {
    if (!containerRef.current) return;
    const initial = containerRef.current.getBoundingClientRect();
    setCanvasSize({ width: initial.width, height: initial.height });
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        setCanvasSize({ width, height });
      }
    });
    resizeObserver.observe(containerRef.current);
    return () => resizeObserver.disconnect();
  }, []);

  const getCanvasPoint = useCallback(
    (e: { clientX: number; clientY: number }): Point => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      return { x: (e.clientX - rect.left) / zoom - scrollX, y: (e.clientY - rect.top) / zoom - scrollY };
    },
    [zoom, scrollX, scrollY]
  );

  const pageSource = (page: PdfPage): CanvasImageSource | null => {
    if (page.content.type === "pdf") {
      const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
      const scale = pickRenderScale(page, zoom * dpr * page.scale);
      return engineRef.current?.getBitmap(page.content.sourceId, page.content.pageIndex, scale, page.edits) ?? null;
    }
    if (page.content.type === "image") return imagesRef.current?.get(page.content.imageId)?.bitmap ?? null;
    return null;
  };

  const pageDropTarget = pageDrag ? findInsertionTarget(layouts, pageDrag.point, zoom) : null;
  const fileDropTarget = fileDrag ? findInsertionTarget(layouts, fileDrag.point, zoom) : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canvasSize) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvasSize.width * dpr;
    canvas.height = canvasSize.height * dpr;
    canvas.style.width = `${canvasSize.width}px`;
    canvas.style.height = `${canvasSize.height}px`;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = shownBg;
    ctx.fillRect(0, 0, canvasSize.width, canvasSize.height);

    ctx.save();
    ctx.scale(zoom, zoom);
    ctx.translate(scrollX, scrollY);

    const dropTarget = pageDropTarget ?? fileDropTarget;
    const wanted = drawFrames(ctx, layouts, {
      engine: engineRef.current,
      images: imagesRef.current,
      zoom,
      dpr,
      viewport,
      selection: docSelection,
      labelFont: LABEL_FONT,
      editingFrameId,
      draggingPageId: pageDrag && !pageDrag.copy ? pageDrag.pageId : null,
      dropFrameId: dropTarget?.frameId,
      hoverAddPageFrameId,
      theme,
    });
    engineRef.current?.setWanted(wanted);

    const pageRects = new Map(layouts.flatMap((l) => l.pages.map((pl) => [pl.page.id, pl.rect] as const)));

    if (findHits.length > 0) {
      const pageLayouts = new Map(layouts.flatMap((l) => l.pages.map((pl) => [pl.page.id, pl] as const)));
      ctx.save();
      findHits.forEach((hit, i) => {
        const pl = pageLayouts.get(hit.pageId);
        if (!pl || !rectsIntersect(pl.rect, viewport)) return;
        const m = pageWorldTransform(pl);
        const active = i === findActive;
        for (const r of hit.rects) {
          const w = transformRect(m, r);
          ctx.fillStyle = active ? "rgba(255, 140, 0, 0.5)" : "rgba(255, 213, 0, 0.38)";
          ctx.fillRect(w.x, w.y, w.width, w.height);
          if (active) {
            ctx.lineWidth = 1.5 / zoom;
            ctx.strokeStyle = "#ff8c00";
            ctx.strokeRect(w.x, w.y, w.width, w.height);
          }
        }
      });
      ctx.restore();
    }
    elements.forEach((el) => {
      if (el.id === textEdit?.element.id) return;
      const clip = el.pageId ? pageRects.get(el.pageId) : undefined;
      if (!clip) {
        renderElement(ctx, el.type === "text" && el.note ? el : themedInk(el, theme), false);
        return;
      }
      // Annotations are clipped to their page, so cropping hides them too.
      ctx.save();
      ctx.beginPath();
      ctx.rect(clip.x, clip.y, clip.width, clip.height);
      ctx.clip();
      renderElement(ctx, el, false);
      ctx.restore();
    });
    if (currentElement) renderElement(ctx, currentElement, false);

    const selectionRect = elementSelectionRect(selectedElements, zoom);
    if (selectionRect && !textEdit) {
      if (selectedElements.length > 1) {
        ctx.save();
        ctx.lineWidth = 1 / zoom;
        ctx.strokeStyle = SELECTION_COLOR;
        for (const el of selectedElements) {
          const b = elementBounds(el);
          ctx.strokeRect(b.x, b.y, b.width, b.height);
        }
        ctx.restore();
      }
      drawSelectionBox(ctx, selectionRect, zoom);
    }

    if (objectMode && objectModeLayout) {
      const m = pageWorldTransform(objectModeLayout);
      const px = 1 / zoom;
      ctx.save();
      ctx.lineWidth = 1.5 * px;
      ctx.strokeStyle = SELECTION_COLOR;
      ctx.setLineDash([6 * px, 4 * px]);
      const page = objectModeLayout.rect;
      ctx.strokeRect(page.x - 3 * px, page.y - 3 * px, page.width + 6 * px, page.height + 6 * px);
      ctx.setLineDash([]);
      const hovered = shownObjects.find((o) => o.index === hoverObject && o.index !== objectMode.selected);
      if (hovered && !objectDrag) {
        const r = transformRect(m, hovered.rect);
        ctx.lineWidth = 1 * px;
        ctx.strokeRect(r.x, r.y, r.width, r.height);
      }
      if (selectedObject) {
        const moved = objectDrag
          ? { ...selectedObject.rect, x: selectedObject.rect.x + objectDrag.dx, y: selectedObject.rect.y + objectDrag.dy }
          : selectedObject.rect;
        if (objectDrag) {
          const from = transformRect(m, selectedObject.rect);
          ctx.setLineDash([3 * px, 3 * px]);
          ctx.lineWidth = 1 * px;
          ctx.strokeRect(from.x, from.y, from.width, from.height);
          ctx.setLineDash([]);
        }
        const r = transformRect(m, moved);
        ctx.fillStyle = "rgba(13, 153, 255, 0.1)";
        ctx.fillRect(r.x, r.y, r.width, r.height);
        ctx.lineWidth = 1.5 * px;
        ctx.strokeRect(r.x, r.y, r.width, r.height);
        const size = 5 * px;
        ctx.fillStyle = "#ffffff";
        for (const [cx, cy] of [[r.x, r.y], [r.x + r.width, r.y], [r.x, r.y + r.height], [r.x + r.width, r.y + r.height]]) {
          ctx.fillRect(cx - size / 2, cy - size / 2, size, size);
          ctx.strokeRect(cx - size / 2, cy - size / 2, size, size);
        }
      }
      ctx.restore();
    }

    if (dropTarget) drawInsertionLine(ctx, dropTarget.lineX, dropTarget.lineY, dropTarget.lineWidth, zoom);

    if (pageDrag) {
      const found = findPage(frames, pageDrag.pageId);
      if (found) {
        const size = pageDisplaySize(found.page);
        const count = pageDrag.group.length;
        ctx.save();
        ctx.translate(pageDrag.point.x - pageDrag.offset.x, pageDrag.point.y - pageDrag.offset.y);
        ctx.globalAlpha = 0.92;
        ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 8;
        ctx.fillStyle = "#ffffff";
        // A multi-page drag shows a small stack behind the pressed page.
        for (let i = Math.min(count - 1, 2); i > 0; i--) {
          ctx.fillStyle = i === 1 ? "#f1f1f4" : "#e2e2e8";
          ctx.fillRect((i * 10) / zoom, (i * 10) / zoom, size.width, size.height);
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, size.width, size.height);
        ctx.shadowColor = "transparent";
        drawPageContent(ctx, found.page, pageSource(found.page));
        ctx.restore();
        const name = frames.find((f) => f.id === pageDropTarget?.frameId)?.name;
        const what = count > 1 ? `${count} pages` : "";
        const verb = pageDrag.copy ? "Copy" : "Move";
        drawDropHint(ctx, pageDrag.point, name ? `${verb} ${what ? `${what} ` : ""}to ${name}` : `New PDF${what ? ` from ${what}` : ""}`, zoom);
      }
    }
    if (fileDrag) {
      const name = frames.find((f) => f.id === fileDropTarget?.frameId)?.name;
      const what = fileDrag.count > 1 ? `${fileDrag.count} files` : "file";
      drawDropHint(ctx, fileDrag.point, name ? `Add ${what} to ${name}` : `Drop ${what} here`, zoom);
    }

    ctx.restore();
  });

  const pageLayoutById = (pageId: string) => {
    for (const layout of layouts) {
      const found = layout.pages.find((p) => p.page.id === pageId);
      if (found) return found;
    }
    return null;
  };

  /** Scrolls a match into view; from far out, zooms to its page first. */
  const revealHit = (hit: SearchHit) => {
    const pl = pageLayoutById(hit.pageId);
    if (!pl) return;
    const m = pageWorldTransform(pl);
    const rect = boundsOf(hit.rects.map((r) => transformRect(m, r))) ?? pl.rect;
    if (zoom < 0.5) {
      zoomToBounds(pl.rect);
      return;
    }
    const margin = 60 / zoom;
    const inView =
      rect.x >= viewport.x + margin &&
      rect.y >= viewport.y + margin &&
      rect.x + rect.width <= viewport.x + viewport.width - margin &&
      rect.y + rect.height <= viewport.y + viewport.height - margin;
    if (inView) return;
    setScrollX(viewport.width / 2 - (rect.x + rect.width / 2));
    setScrollY(viewport.height / 2 - (rect.y + rect.height / 2));
  };

  if (findResult?.reveal) {
    setFindResult({ ...findResult, reveal: false });
    revealHit(findResult.hits[0]);
  }

  const stepFind = (delta: 1 | -1) => {
    const n = findHits.length;
    if (n === 0) return;
    const next = (findActive + delta + n) % n;
    setFindIndex(next);
    revealHit(findHits[next]);
  };

  const openFind = () => setFind((f) => ({ ...f, open: true, focus: f.focus + 1 }));

  /** The PDF object under a canvas point in object mode. */
  const objectAt = (point: Point) => {
    if (!objectModeLayout) return null;
    const source = applyAffine(invertAffine(pageWorldTransform(objectModeLayout)), point);
    return hitTestObject(shownObjects, source, 3 / (zoom * objectModeLayout.page.scale));
  };

  const enterObjectMode = (pageId: string) => {
    const found = findPage(frames, pageId);
    if (found?.page.content.type !== "pdf") return;
    if (textEdit) commitTextEdit();
    setCropPageId(null);
    setSelectedIds(new Set());
    setDocSelection(null);
    setActiveTool("selection");
    setObjectMode({ pageId, selected: null });
  };

  const editObject = (change: (edit: ObjectEdit) => ObjectEdit) => {
    if (!objectMode || objectMode.selected == null) return;
    const index = objectMode.selected;
    setFrames((prev) => updatePage(prev, objectMode.pageId, (p) => ({ ...p, edits: withObjectEdit(p.edits, index, change) })));
  };

  /** Moves the selected object by a canvas-space offset. */
  const moveObject = (dx: number, dy: number) => {
    if (!objectModeLayout) return;
    const d = worldToSourceDelta(objectModeLayout, dx, dy);
    editObject((e) => ({ ...e, dx: (e.dx ?? 0) + d.dx, dy: (e.dy ?? 0) + d.dy }));
  };

  const deleteObject = () => {
    if (!selectedObject || !objectMode) return;
    editObject(() => ({ deleted: true }));
    setObjectMode({ ...objectMode, selected: null });
  };

  /** Hit-tests the page chrome the cursor can grab: crop handles, the crop window, or the selected page's handles. */
  const hitPageChrome = (point: Point) => {
    if (cropPageId) {
      const pl = pageLayoutById(cropPageId);
      if (pl) {
        const window = cropWindowRect(pl);
        const handle = hitTestHandles(window, point, zoom);
        if (handle) return { kind: "crop-handle" as const, pl, handle };
        if (rectContains(pl.rect, point)) return { kind: "crop-pan" as const, pl };
      }
    }
    if (docSelection?.kind === "page" && !docSelection.more?.length && !cropPageId) {
      const pl = pageLayoutById(docSelection.pageId);
      const handle = pl ? hitTestHandles(pl.rect, point, zoom) : null;
      if (pl && handle) return { kind: "page-handle" as const, pl, handle };
    }
    return null;
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (textEdit) {
      // Clicking away finishes the text; keep focus where it is so the editor doesn't also blur-commit.
      e.preventDefault();
      commitTextEdit();
      return;
    }
    if (e.button === 1 || spacePressed || activeTool === "hand") {
      e.preventDefault();
      setIsPanning(true);
      return;
    }
    if (isLocked || e.button !== 0) return;
    const point = getCanvasPoint(e);
    const menuFrame = activeTool === "selection" ? hitTestFrameMenu(layouts, point, zoom) : null;
    if (menuFrame) {
      const handle = frameMenuHandle(menuFrame.box, zoom);
      const canvasRect = canvasRef.current?.getBoundingClientRect();
      setSelectedIds(new Set());
      setDocSelection({ kind: "frame", frameId: menuFrame.frame.id });
      setContextMenu({
        x: (canvasRect?.left ?? 0) + (handle.x + scrollX) * zoom - 8,
        y: (canvasRect?.top ?? 0) + (handle.y + scrollY) * zoom + 14,
        kind: "frame",
      });
      return;
    }
    const addPageFrame = activeTool === "selection" ? hitTestAddPage(layouts, point, zoom) : null;
    if (addPageFrame) {
      const pill = addPageButton(addPageFrame.box, zoom);
      const canvasRect = canvasRef.current?.getBoundingClientRect();
      setSelectedIds(new Set());
      setDocSelection({ kind: "frame", frameId: addPageFrame.frame.id });
      setContextMenu({
        x: (canvasRect?.left ?? 0) + (pill.x + scrollX) * zoom,
        y: (canvasRect?.top ?? 0) + (pill.y + pill.height + scrollY) * zoom + 4,
        kind: "add-page",
      });
      return;
    }
    setStartPoint(point);
    setIsDrawing(true);
    setMenuOpen(false);

    if (activeTool === "selection" && objectMode) {
      if (objectModeLayout && rectContains(objectModeLayout.rect, point)) {
        const hit = objectAt(point);
        setObjectMode({ ...objectMode, selected: hit?.index ?? null });
        if (hit) interactionRef.current = { type: "object-move", pageId: objectMode.pageId, index: hit.index, start: point, delta: null };
        return;
      }
      // Clicking off the page leaves object mode, then acts as a normal click.
      setObjectMode(null);
    }

    if (activeTool === "selection") {
      const chrome = hitPageChrome(point);
      if (chrome?.kind === "crop-handle" || chrome?.kind === "crop-pan") {
        interactionRef.current = {
          type: "crop",
          pageId: chrome.pl.page.id,
          handle: chrome.kind === "crop-handle" ? chrome.handle : null,
          start: point,
          startCrop: displayCrop(chrome.pl.page),
        };
        return;
      }
      if (chrome?.kind === "page-handle") {
        const { page, rect } = chrome.pl;
        if (e.ctrlKey || e.metaKey) {
          setCropTemporary(true);
          setCropPageId(page.id);
          interactionRef.current = { type: "crop", pageId: page.id, handle: chrome.handle, start: point, startCrop: displayCrop(page) };
        } else {
          interactionRef.current = {
            type: "page-resize",
            pageId: page.id,
            handle: chrome.handle,
            startScale: page.scale,
            center: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
            half: { w: rect.width / 2, h: rect.height / 2 },
          };
        }
        return;
      }
      const selectionRect = elementSelectionRect(selectedElements, zoom);
      const elementHandle = selectionRect ? hitTestHandles(selectionRect, point, zoom) : null;
      if (selectionRect && elementHandle) {
        interactionRef.current = {
          type: "elements-resize",
          handle: elementHandle,
          start: selectedElements,
          // Text and mixed selections scale uniformly; plain shapes stretch freely unless Shift is held.
          proportional: e.shiftKey || selectedElements.some((el) => el.type === "text" || el.type === "image"),
        };
        return;
      }
      if (cropPageId) {
        setCropTemporary(false);
        setCropPageId(null);
      }

      const element = getElementAtPosition(elements, point.x, point.y);
      if (!element) {
        if (!e.shiftKey) setSelectedIds(new Set());
        const docHit = hitTestFrames(layouts, point, zoom);
        const toggle = e.shiftKey || e.ctrlKey || e.metaKey;
        if (toggle && docHit?.kind === "page" && docSelection?.kind === "page") {
          const ids = selectedPageIds(docSelection);
          if (ids.includes(docHit.pageId)) {
            const rest = ids.filter((id) => id !== docHit.pageId);
            const next = rest.length > 0 ? findPage(frames, rest[0]) : null;
            setDocSelection(next ? { kind: "page", frameId: next.frame.id, pageId: rest[0], more: rest.slice(1) } : null);
          } else {
            setDocSelection({ ...docHit, more: ids });
          }
          return;
        }
        const keepGroup = docHit?.kind === "page" && selectedPageIds(docSelection).length > 1 && selectedPageIds(docSelection).includes(docHit.pageId);
        if (keepGroup && docSelection?.kind === "page") {
          // Pressing a page that's already in a multi-selection keeps the group so it can be dragged together.
          setDocSelection({ ...docHit, more: selectedPageIds(docSelection).filter((id) => id !== docHit.pageId) });
        } else {
          setDocSelection(docHit);
        }
        if (docHit?.kind === "frame") {
          const layout = layouts.find((l) => l.frame.id === docHit.frameId);
          const box = layout?.box;
          // Loose drawings over the PDF come along; ones attached to pages already follow them.
          const elementIds = new Set(box ? elements.filter((el) => !el.pageId && rectsIntersect(elementBounds(el), box)).map((el) => el.id) : []);
          interactionRef.current = { type: "frame-drag", frameId: docHit.frameId, last: point, elementIds };
        } else if (docHit?.kind === "page") {
          const pl = pageLayoutById(docHit.pageId);
          if (pl) {
            interactionRef.current = {
              type: "page-press",
              pageId: docHit.pageId,
              start: point,
              offset: { x: point.x - pl.rect.x, y: point.y - pl.rect.y },
              group: keepGroup ? selectedPageIds(docSelection) : [docHit.pageId],
            };
          }
        }
        return;
      }
      setDocSelection(null);
      let ids = selectedIds;
      if (e.shiftKey) {
        ids = new Set(selectedIds);
        if (ids.has(element.id)) ids.delete(element.id);
        else ids.add(element.id);
      } else if (!selectedIds.has(element.id)) {
        ids = new Set([element.id]);
      }
      setSelectedIds(ids);
      if (ids.size > 0) interactionRef.current = { type: "elements-move", ids, last: point };
      setStyle((current) => styleFromElement(element, current));
    } else if (activeTool === "eraser") {
      const element = getElementAtPosition(elements, point.x, point.y);
      if (element) setElements((prev) => prev.filter((el) => el.id !== element.id));
    } else if (activeTool === "text") {
      setIsDrawing(false);
      const hit = getElementAtPosition(elements, point.x, point.y);
      if (hit?.type === "text") {
        startTextEdit(hit, false);
      } else {
        const draft = newTextElement({ x: point.x, y: point.y - (style.fontSize * LINE_HEIGHT) / 2 });
        startTextEdit({ ...draft, strokeColor: inkFor(point, draft.strokeColor) }, true);
      }
    } else if (activeTool === "note") {
      setIsDrawing(false);
      const hit = getElementAtPosition(elements, point.x, point.y);
      startTextEdit(hit?.type === "text" && hit.note ? hit : newNote(point), !(hit?.type === "text" && hit.note));
    } else {
      const toolType = activeTool === "diamond" || activeTool === "whiteout" ? "rectangle" : activeTool === "highlighter" ? "freedraw" : activeTool;
      let newElement = createElement(toolType as ElementType, point.x, point.y, {
        strokeColor: inkFor(point, style.strokeColor),
        fillColor: style.backgroundColor,
        strokeWidth: style.strokeWidth,
        strokeStyle: style.strokeStyle,
        sloppiness: style.sloppiness,
        edgeStyle: style.edgeStyle,
        opacity: style.opacity / 100,
      });
      if (activeTool === "highlighter" && newElement.type === "freedraw") {
        newElement = {
          ...newElement,
          strokeColor: style.strokeColor === DEFAULT_STYLE.strokeColor || style.strokeColor === "#1e1e1e" ? HIGHLIGHT_COLOR : style.strokeColor,
          strokeWidth: 16,
          strokeStyle: "solid",
          opacity: 0.55,
          highlighter: true,
        };
      } else if (activeTool === "whiteout" && newElement.type === "rectangle") {
        newElement = { ...newElement, fillColor: "#ffffff", strokeColor: "transparent", strokeStyle: "solid", edgeStyle: "sharp", sloppiness: "architect", opacity: 1 };
      }
      setCurrentElement(newElement);
    }
  };

  /** White ink is the dark-canvas default but vanishes on paper, so it turns dark over pages. */
  const inkFor = (point: Point, color: string) =>
    color === DEFAULT_STYLE.strokeColor && hitTestFrames(layouts, point, zoom)?.kind === "page" ? "#1e1e1e" : color;

  const updateHoverCursor = (point: Point) => {
    let cursor: string | null = null;
    let addPageId: string | null = null;
    if (objectMode && activeTool === "selection" && !spacePressed) {
      const hit = objectModeLayout && rectContains(objectModeLayout.rect, point) ? objectAt(point) : null;
      const index = hit?.index ?? null;
      if (index !== hoverObject) setHoverObject(index);
      cursor = hit && hit.index === objectMode.selected ? "move" : null;
      if (cursor !== hoverCursor) setHoverCursor(cursor);
      return;
    }
    if (activeTool === "selection" && !spacePressed) {
      const chrome = hitPageChrome(point);
      const addPage = chrome ? null : hitTestAddPage(layouts, point, zoom);
      if (chrome?.kind === "crop-handle" || chrome?.kind === "page-handle") cursor = CURSOR_FOR_HANDLE[chrome.handle.id];
      else if (chrome?.kind === "crop-pan") cursor = "move";
      else if (addPage) {
        cursor = "pointer";
        addPageId = addPage.frame.id;
      } else if (hitTestFrameMenu(layouts, point, zoom)) cursor = "pointer";
      else {
        const selectionRect = elementSelectionRect(selectedElements, zoom);
        const handle = selectionRect ? hitTestHandles(selectionRect, point, zoom) : null;
        if (handle) cursor = CURSOR_FOR_HANDLE[handle.id];
      }
    }
    if (cursor !== hoverCursor) setHoverCursor(cursor);
    if (addPageId !== hoverAddPageFrameId) setHoverAddPageFrameId(addPageId);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning) {
      setScrollX((prev) => prev + e.movementX / zoom);
      setScrollY((prev) => prev + e.movementY / zoom);
      return;
    }
    const point = getCanvasPoint(e);
    if (!isDrawing || !startPoint) {
      updateHoverCursor(point);
      return;
    }

    const interaction = interactionRef.current;
    if (interaction) {
      switch (interaction.type) {
        case "elements-move": {
          const dx = point.x - interaction.last.x;
          const dy = point.y - interaction.last.y;
          interaction.last = point;
          setElements((prev) => prev.map((el) => (interaction.ids.has(el.id) ? translateElement(el, dx, dy) : el)));
          return;
        }
        case "elements-resize": {
          const { handle } = interaction;
          // Handles sit on the padded box; do the math on the drawings' real bounds so the fixed corner stays put.
          const pad = 4 / zoom;
          const r = getCommonBounds(interaction.start);
          const minSize = 8 / zoom;
          let left = r.x;
          let top = r.y;
          let right = r.x + r.width;
          let bottom = r.y + r.height;
          if (handle.hx === -1) left = Math.min(point.x + pad, right - minSize);
          if (handle.hx === 1) right = Math.max(point.x - pad, left + minSize);
          if (handle.vy === -1) top = Math.min(point.y + pad, bottom - minSize);
          if (handle.vy === 1) bottom = Math.max(point.y - pad, top + minSize);
          let sx = r.width > 1e-6 ? (right - left) / r.width : 1;
          let sy = r.height > 1e-6 ? (bottom - top) / r.height : 1;
          if (interaction.proportional || e.shiftKey) {
            const s = handle.hx === 0 ? sy : handle.vy === 0 ? sx : Math.max(sx, sy);
            sx = s;
            sy = s;
            // Grow away from the fixed edge/corner; edge handles grow evenly around the center.
            const width = r.width * s;
            const height = r.height * s;
            left = handle.hx === -1 ? r.x + r.width - width : handle.hx === 1 ? r.x : r.x + (r.width - width) / 2;
            top = handle.vy === -1 ? r.y + r.height - height : handle.vy === 1 ? r.y : r.y + (r.height - height) / 2;
          }
          const m: Affine = [sx, 0, 0, sy, left - r.x * sx, top - r.y * sy];
          const scaled = new Map(interaction.start.map((el) => [el.id, transformElement(el, m)]));
          setElements((prev) => prev.map((el) => scaled.get(el.id) ?? el));
          return;
        }
        case "frame-drag": {
          const dx = point.x - interaction.last.x;
          const dy = point.y - interaction.last.y;
          interaction.last = point;
          setFrames((prev) => prev.map((f) => (f.id === interaction.frameId ? { ...f, x: f.x + dx, y: f.y + dy } : f)));
          if (interaction.elementIds.size > 0) {
            setElements((prev) => prev.map((el) => (interaction.elementIds.has(el.id) ? translateElement(el, dx, dy) : el)));
          }
          return;
        }
        case "page-press": {
          if (pageDrag) {
            setPageDrag({ ...pageDrag, point, copy: e.altKey });
          } else if (Math.hypot(point.x - interaction.start.x, point.y - interaction.start.y) * zoom > DRAG_THRESHOLD) {
            setPageDrag({ pageId: interaction.pageId, point, offset: interaction.offset, group: interaction.group, copy: e.altKey });
          }
          return;
        }
        case "page-resize": {
          const factors: number[] = [];
          if (interaction.handle.hx !== 0) factors.push(Math.abs(point.x - interaction.center.x) / interaction.half.w);
          if (interaction.handle.vy !== 0) factors.push(Math.abs(point.y - interaction.center.y) / interaction.half.h);
          const scale = clamp(Math.round(interaction.startScale * Math.max(...factors) * 100) / 100, MIN_PAGE_SCALE, MAX_PAGE_SCALE);
          setFrames((prev) => updatePage(prev, interaction.pageId, (p) => (p.scale === scale ? p : { ...p, scale })));
          return;
        }
        case "crop": {
          const dx = point.x - interaction.start.x;
          const dy = point.y - interaction.start.y;
          setFrames((prev) => updatePage(prev, interaction.pageId, (p) => cropPage(p, interaction.startCrop, interaction.handle, dx, dy)));
          return;
        }
        case "object-move": {
          const dx = point.x - interaction.start.x;
          const dy = point.y - interaction.start.y;
          if (!interaction.delta && Math.hypot(dx, dy) * zoom < DRAG_THRESHOLD) return;
          const pl = pageLayoutById(interaction.pageId);
          if (!pl) return;
          interaction.delta = worldToSourceDelta(pl, dx, dy);
          setObjectDrag(interaction.delta);
          return;
        }
      }
    }

    if (activeTool === "eraser") {
      const element = getElementAtPosition(elements, point.x, point.y);
      if (element) setElements((prev) => prev.filter((el) => el.id !== element.id));
    } else if (currentElement) {
      // Functional updates: several pointer moves can arrive before React re-renders.
      setCurrentElement((current) => {
        if (!current) return current;
        const width = point.x - current.x;
        const height = point.y - current.y;
        if (current.type === "freedraw") {
          const points = current.points.length === 0 ? [{ x: 0, y: 0 }] : current.points;
          return updateElement(current, { points: [...points, { x: width, y: height }] });
        }
        if (current.type === "line" || current.type === "arrow") {
          return updateElement(current, {
            points: [{ x: 0, y: 0 }, { x: width, y: height }],
            width: Math.abs(width),
            height: Math.abs(height),
          });
        }
        return updateElement(current, { width, height });
      });
    }
  };

  const handleMouseUp = () => {
    if (currentElement) {
      const finished = attachToPage(normalizeElement(currentElement));
      setElements((prev) => [...prev, finished]);
      setSelectedIds(new Set([finished.id]));
    }
    const interaction = interactionRef.current;
    if (
      interaction?.type === "elements-move" ||
      interaction?.type === "elements-resize" ||
      (interaction?.type === "frame-drag" && interaction.elementIds.size > 0)
    ) {
      const ids =
        interaction.type === "elements-move"
          ? interaction.ids
          : interaction.type === "elements-resize"
            ? new Set(interaction.start.map((el) => el.id))
            : interaction.elementIds;
      setElements((prev) => prev.map((el) => (ids.has(el.id) ? attachToPage(el) : el)));
    }
    if (interaction?.type === "page-press" && pageDrag) {
      const found = findPage(frames, pageDrag.pageId);
      if (found) {
        const target = findInsertionTarget(layouts, pageDrag.point, zoom);
        const newFrameAt = { x: pageDrag.point.x - pageDrag.offset.x - FRAME_PADDING, y: pageDrag.point.y - pageDrag.offset.y - FRAME_PADDING };
        const single = pageDrag.group.length === 1 && !pageDrag.copy;
        if (single) {
          const to = target ? { frameId: target.frameId, index: target.index } : { newFrameAt, name: `${found.frame.name} – page ${found.index + 1}` };
          setFrames((prev) => movePage(prev, pageDrag.pageId, to));
          setDocSelection({ kind: "page", frameId: target?.frameId ?? found.frame.id, pageId: pageDrag.pageId });
        } else {
          const name = pageDrag.group.length === 1 ? `${found.frame.name} – page ${found.index + 1}` : `${found.frame.name} – ${pageDrag.group.length} pages`;
          const to = target ? { frameId: target.frameId, index: target.index } : { newFrameAt, name };
          const result = movePages(frames, pageDrag.group, to, pageDrag.copy);
          setFrames(result.frames);
          if (pageDrag.copy) cloneAnnotations(new Map(pagesInOrder(frames, pageDrag.group).map((p, i) => [p.page.id, result.pages[i].id])));
          const placed = result.pages.map((p) => p.id);
          const primary = pageDrag.copy ? placed[pagesInOrder(frames, pageDrag.group).findIndex((p) => p.page.id === pageDrag.pageId)] : pageDrag.pageId;
          setDocSelection({ kind: "page", frameId: "", pageId: primary, more: placed.filter((id) => id !== primary) });
        }
      }
    }
    if (interaction?.type === "page-press" && !pageDrag && interaction.group.length > 1) {
      setDocSelection({ kind: "page", frameId: "", pageId: interaction.pageId });
    }
    if (interaction?.type === "crop" && cropTemporary) {
      setCropTemporary(false);
      setCropPageId(null);
    }
    if (interaction?.type === "object-move" && interaction.delta) {
      const { index, pageId, delta } = interaction;
      setFrames((prev) =>
        updatePage(prev, pageId, (p) => ({
          ...p,
          edits: withObjectEdit(p.edits, index, (e) => ({ ...e, dx: (e.dx ?? 0) + delta.dx, dy: (e.dy ?? 0) + delta.dy })),
        }))
      );
    }
    setObjectDrag(null);
    interactionRef.current = null;
    setPageDrag(null);
    setIsDrawing(false);
    setIsPanning(false);
    setCurrentElement(null);
    setStartPoint(null);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (activeTool !== "selection" || textEdit) return;
    const point = getCanvasPoint(e);
    const element = getElementAtPosition(elements, point.x, point.y);
    if (element?.type === "text") {
      startTextEdit(element, false);
      return;
    }
    if (!element && !hitTestFrames(layouts, point, zoom)) {
      // Double-click on empty canvas starts text, like Excalidraw.
      startTextEdit(newTextElement({ x: point.x, y: point.y - (style.fontSize * LINE_HEIGHT) / 2 }), true);
      return;
    }
    const label = hitTestFrameLabel(layouts, point, zoom);
    if (label) {
      setDocSelection({ kind: "frame", frameId: label.frame.id });
      setEditingFrameId(label.frame.id);
      return;
    }
    const hit = hitTestFrames(layouts, point, zoom);
    if (hit?.kind === "page" && findPage(frames, hit.pageId)?.page.content.type === "pdf" && cropPageId !== hit.pageId) {
      // Like entering a group in Figma: double-click goes into the page's own PDF content.
      enterObjectMode(hit.pageId);
      return;
    }
    if (hit?.kind === "page" && cropPageId !== hit.pageId) {
      setDocSelection(hit);
      setCropTemporary(false);
      setCropPageId(hit.pageId);
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      const rect = canvasRef.current?.getBoundingClientRect();
      const anchor = rect ? { x: e.clientX - rect.left, y: e.clientY - rect.top } : undefined;
      zoomAround(zoom * Math.exp(-e.deltaY * 0.002), anchor);
    } else {
      const dx = e.shiftKey ? e.deltaY : e.deltaX;
      const dy = e.shiftKey ? 0 : e.deltaY;
      setScrollX((prev) => prev - dx / zoom);
      setScrollY((prev) => prev - dy / zoom);
    }
  };

  // ---------- document actions ----------

  const selectedFrame = docSelection ? frames.find((f) => f.id === docSelection.frameId) ?? null : null;
  const selectedPage = docSelection?.kind === "page" ? findPage(frames, docSelection.pageId) : null;
  /** All selected pages in document order; more than one when Shift/Ctrl-clicking pages. */
  const pageSelection = pagesInOrder(frames, selectedPageIds(docSelection));
  const multiPage = pageSelection.length > 1;
  const pageSelectionName = selectedPage ? `${selectedPage.frame.name} – ${multiPage ? `${pageSelection.length} pages` : `page ${selectedPage.index + 1}`}` : "";

  const exportContext = (): ExportContext | null => {
    const engine = engineRef.current;
    const images = imagesRef.current;
    if (!engine || !images) return null;
    const flatLayouts = frames.map((f) => layoutFrame(f));
    return {
      engine,
      images,
      annotationsFor: (page) => {
        const pl = flatLayouts.flatMap((l) => l.pages).find((p) => p.page.id === page.id);
        if (!pl) return null;
        const { rect } = pl;
        const placed = pageWorldTransform(pl);
        const over = elements.flatMap((el) => {
          if (el.isDeleted) return [];
          if (!el.pageId) return rectsIntersect(elementBounds(el), rect) ? [el] : [];
          if (el.pageId !== page.id || !el.anchor) return [];
          return [sameAffine(el.anchor, placed) ? el : transformElement(el, multiplyAffine(placed, invertAffine(el.anchor)))];
        });
        return over.length > 0 ? { elements: over, rect } : null;
      },
      fontBytes: (family) => fontBytesRef.current.get(family),
    };
  };

  const runExport = async (label: string, work: (ctx: ExportContext) => Promise<void>) => {
    const ctx = exportContext();
    if (!ctx) return;
    const id = toast.loading(`Exporting ${label}…`);
    try {
      await work(ctx);
      toast.success(`Exported ${label}`, { id });
    } catch (error) {
      toast.error(`Couldn't export ${label}`, { id, description: error instanceof Error ? error.message : undefined });
    }
  };

  const exportFrames = (targets: PdfFrame[]) => {
    if (targets.length === 0) {
      toast("Nothing to export yet", { description: "Drop a PDF or an image on the canvas first." });
      return;
    }
    if (targets.length === 1) {
      const [frame] = targets;
      void runExport(frame.name, async (ctx) => downloadBlob(pdfBlob(await buildPdf(frame.pages, ctx)), `${safeFileName(frame.name)}.pdf`));
      return;
    }
    void runExport(`${targets.length} PDFs`, async (ctx) => {
      const zip = new JSZip();
      const names = uniqueNames(targets.map((f) => f.name), "pdf");
      for (let i = 0; i < targets.length; i++) zip.file(names[i], await buildPdf(targets[i].pages, ctx));
      downloadBlob(await zip.generateAsync({ type: "blob" }), "hellyeahpdf.zip");
    });
  };

  const exportSelectionPdf = () => {
    if (selectedPage) {
      const name = pageSelectionName;
      const pages = pageSelection.map((p) => p.page);
      void runExport(name, async (ctx) => downloadBlob(pdfBlob(await buildPdf(pages, ctx)), `${safeFileName(name)}.pdf`));
    } else if (selectedFrame) {
      exportFrames([selectedFrame]);
    } else {
      exportFrames(frames);
    }
  };

  const exportSelectionPng = (pixelsPerPoint: number) => {
    const zipPages = (label: string, name: string, pages: PdfPage[]) =>
      void runExport(label, async (ctx) => {
        const zip = new JSZip();
        for (let i = 0; i < pages.length; i++) {
          zip.file(`${safeFileName(name)}-${String(i + 1).padStart(2, "0")}.png`, await renderPagePng(pages[i], ctx, pixelsPerPoint));
        }
        downloadBlob(await zip.generateAsync({ type: "blob" }), `${safeFileName(name)}-pages.zip`);
      });
    if (selectedPage && multiPage) {
      zipPages(pageSelectionName, selectedPage.frame.name, pageSelection.map((p) => p.page));
    } else if (selectedPage) {
      const name = pageSelectionName;
      void runExport(name, async (ctx) => downloadBlob(await renderPagePng(selectedPage.page, ctx, pixelsPerPoint), `${safeFileName(name)}.png`));
    } else if (selectedFrame) {
      zipPages(`${selectedFrame.name} pages`, selectedFrame.name, selectedFrame.pages);
    }
  };

  const rotateSelection = (delta: 90 | -90) => {
    if (selectedPage) setFrames((prev) => updatePages(prev, selectedPageIds(docSelection), (p) => rotatePage(p, delta)));
    else if (selectedFrame) setFrames((prev) => updateFramePages(prev, selectedFrame.id, (p) => rotatePage(p, delta)));
  };

  /** Copies the selected pages into a new PDF next to the others, leaving the originals in place. */
  const newPdfFromSelection = () => {
    if (!selectedPage) return;
    const result = movePages(frames, selectedPageIds(docSelection), { newFrameAt: nextFramePosition(layouts), name: pageSelectionName }, true);
    setFrames(result.frames);
    cloneAnnotations(new Map(pageSelection.map((p, i) => [p.page.id, result.pages[i].id])));
    const [first, ...rest] = result.pages.map((p) => p.id);
    setDocSelection({ kind: "page", frameId: "", pageId: first, more: rest });
    toast.success(`New PDF with ${result.pages.length} ${result.pages.length === 1 ? "page" : "pages"}`);
  };

  /** Blank pages take the size outright; PDF and image pages scale to fit it, keeping their proportions. */
  const resizePageTo = (page: PdfPage, width: number, height: number): PdfPage => {
    if (page.content.type === "blank") {
      const swap = page.rotation % 180 !== 0;
      return { ...page, width: swap ? height : width, height: swap ? width : height, crop: undefined, scale: 1 };
    }
    return { ...page, scale: clamp(fitScale(page, width, height), MIN_PAGE_SCALE, MAX_PAGE_SCALE) };
  };

  const addBlankPage = (template?: PageTemplate) => {
    const frame = selectedFrame;
    if (!frame) return;
    const size = nextPageSize(selectedPage?.page ?? frame.pages[frame.pages.length - 1]);
    const page = newPage(template ? { type: "blank", template } : { type: "blank" }, size.width, size.height, nanoid());
    const index = selectedPage ? selectedPage.index + 1 : frame.pages.length;
    setFrames((prev) => insertPages(prev, frame.id, index, [page]));
    setDocSelection({ kind: "page", frameId: frame.id, pageId: page.id });
  };

  const toggleCrop = () => {
    if (!selectedPage) return;
    setCropTemporary(false);
    setCropPageId((id) => (id === selectedPage.page.id ? null : selectedPage.page.id));
  };

  const deleteSelection = () => {
    if (selectedIds.size > 0) {
      setElements((prev) => prev.filter((el) => !selectedIds.has(el.id)));
      setSelectedIds(new Set());
      return true;
    }
    if (selectedPage && multiPage) {
      setFrames((prev) => removePages(prev, selectedPageIds(docSelection)));
      setDocSelection(null);
      return true;
    }
    if (selectedPage) {
      const { frame, index } = selectedPage;
      const nextPage = frame.pages[index + 1] ?? frame.pages[index - 1];
      setFrames((prev) => removePage(prev, selectedPage.page.id));
      setDocSelection(nextPage ? { kind: "page", frameId: frame.id, pageId: nextPage.id } : null);
      return true;
    }
    if (selectedFrame) {
      const box = layouts.find((l) => l.frame.id === selectedFrame.id)?.box;
      setFrames((prev) => prev.filter((f) => f.id !== selectedFrame.id));
      // Annotations drawn on the PDF go with it.
      if (box) setElements((prev) => prev.filter((el) => !rectsIntersect(elementBounds(el), box)));
      setDocSelection(null);
      return true;
    }
    return false;
  };

  const copySelection = (): boolean => {
    if (selectedElements.length > 0) {
      clipboardRef.current = { kind: "elements", elements: selectedElements };
      return true;
    }
    if (selectedPage) {
      clipboardRef.current = { kind: "pages", pages: pageSelection.map((p) => p.page), name: selectedPage.frame.name };
      return true;
    }
    if (selectedFrame) {
      clipboardRef.current = { kind: "frame", frame: selectedFrame };
      return true;
    }
    return false;
  };

  const pasteClipboard = (clip: Clipboard | null = clipboardRef.current) => {
    if (!clip) return;
    if (clip.kind === "elements") {
      const copies = clip.elements.map((el) => attachToPage({ ...translateElement(el, 20, 20), id: nanoid() } as CanvasElement));
      clipboardRef.current = { kind: "elements", elements: copies };
      setElements((prev) => [...prev, ...copies]);
      setSelectedIds(new Set(copies.map((el) => el.id)));
      setDocSelection(null);
      return;
    }
    if (clip.kind === "pages") {
      const pages = clip.pages.map(clonePage);
      cloneAnnotations(new Map(clip.pages.map((p, i) => [p.id, pages[i].id])));
      if (selectedFrame) {
        const index = selectedPage ? selectedPage.index + 1 : selectedFrame.pages.length;
        setFrames((prev) => insertPages(prev, selectedFrame.id, index, pages));
        setDocSelection({ kind: "page", frameId: selectedFrame.id, pageId: pages[0].id });
      } else {
        const at = nextFramePosition(layouts);
        const frame: PdfFrame = { id: nanoid(), name: copyName(clip.name, frames.map((f) => f.name)), ...at, pages };
        setFrames((prev) => [...prev, frame]);
        setDocSelection({ kind: "frame", frameId: frame.id });
      }
      setSelectedIds(new Set());
      return;
    }
    const frame = cloneFrame(clip.frame, nextFramePosition(layouts), copyName(clip.frame.name, frames.map((f) => f.name)));
    setFrames((prev) => [...prev, frame]);
    cloneAnnotations(new Map(clip.frame.pages.map((p, i) => [p.id, frame.pages[i].id])));
    setSelectedIds(new Set());
    setDocSelection({ kind: "frame", frameId: frame.id });
  };

  const duplicateSelection = () => {
    if (selectedElements.length > 0) {
      pasteClipboard({ kind: "elements", elements: selectedElements });
    } else if (selectedPage) {
      // Each copy lands right after its original.
      const copies = new Map(pageSelection.map((p) => [p.page.id, clonePage(p.page)]));
      setFrames((prev) =>
        prev.map((f) =>
          f.pages.some((p) => copies.has(p.id)) ? { ...f, pages: f.pages.flatMap((p) => (copies.has(p.id) ? [p, copies.get(p.id)!] : [p])) } : f
        )
      );
      cloneAnnotations(new Map([...copies].map(([id, copy]) => [id, copy.id])));
      const primary = copies.get(selectedPage.page.id)!.id;
      const rest = [...copies.values()].map((p) => p.id).filter((id) => id !== primary);
      setDocSelection({ kind: "page", frameId: selectedPage.frame.id, pageId: primary, more: rest });
    } else if (selectedFrame) {
      pasteClipboard({ kind: "frame", frame: selectedFrame });
    }
  };

  const nudge = (dx: number, dy: number) => {
    if (selectedIds.size > 0) {
      updateSelected((el) => attachToPage(translateElement(el, dx, dy)));
    } else if (selectedPage && !multiPage && dx === 0) {
      const { frame, index, page } = selectedPage;
      const to = dy < 0 ? index - 1 : index + 2;
      if (to >= 0 && to <= frame.pages.length) setFrames((prev) => movePage(prev, page.id, { frameId: frame.id, index: to }));
    } else if (selectedFrame && !selectedPage) {
      setFrames((prev) => prev.map((f) => (f.id === selectedFrame.id ? { ...f, x: f.x + dx, y: f.y + dy } : f)));
    }
  };

  const reorderElements = (direction: "forward" | "backward" | "front" | "back") => {
    if (selectedIds.size === 0) return;
    setElements((prev) => {
      const picked = prev.filter((el) => selectedIds.has(el.id));
      const rest = prev.filter((el) => !selectedIds.has(el.id));
      if (direction === "front") return [...rest, ...picked];
      if (direction === "back") return [...picked, ...rest];
      const next = [...prev];
      const indices = next.map((el, i) => (selectedIds.has(el.id) ? i : -1)).filter((i) => i >= 0);
      if (direction === "forward") {
        for (const i of indices.reverse()) {
          if (i < next.length - 1 && !selectedIds.has(next[i + 1].id)) [next[i], next[i + 1]] = [next[i + 1], next[i]];
        }
      } else {
        for (const i of indices) {
          if (i > 0 && !selectedIds.has(next[i - 1].id)) [next[i], next[i - 1]] = [next[i - 1], next[i]];
        }
      }
      return next;
    });
  };

  const docActions: DocActions = {
    renameFrame: (name) => selectedFrame && setFrames((prev) => prev.map((f) => (f.id === selectedFrame.id ? { ...f, name } : f))),
    framePosition: ({ x, y }) =>
      selectedFrame && setFrames((prev) => prev.map((f) => (f.id === selectedFrame.id ? { ...f, x: x ?? f.x, y: y ?? f.y } : f))),
    rotate: rotateSelection,
    addBlankPage: (template) => addBlankPage(template),
    newPdfFromSelection,
    setScale: (scale) =>
      selectedPage &&
      setFrames((prev) => updatePage(prev, selectedPage.page.id, (p) => ({ ...p, scale: clamp(scale, MIN_PAGE_SCALE, MAX_PAGE_SCALE) }))),
    setPageSize: (width, height) => {
      const ids = selectedPageIds(docSelection);
      if (ids.length === 0) return;
      setFrames((prev) => updatePages(prev, ids, (p) => resizePageTo(p, width, height)));
    },
    setTemplate: (template) => {
      const ids = selectedPageIds(docSelection);
      setFrames((prev) =>
        updatePages(prev, ids, (p) =>
          p.content.type === "blank" ? { ...p, content: template ? { type: "blank", template } : { type: "blank" } } : p
        )
      );
    },
    matchPageSizes: (target) => {
      if (!selectedFrame) return;
      const sizes = selectedFrame.pages.map((p) => pageDisplaySize(p));
      const width = target === "widest" ? Math.max(...sizes.map((s) => s.width)) : target.width;
      setFrames((prev) =>
        updateFramePages(prev, selectedFrame.id, (p) =>
          target === "widest"
            ? { ...p, scale: clamp((p.scale * width) / pageDisplaySize(p).width, MIN_PAGE_SCALE, MAX_PAGE_SCALE) }
            : resizePageTo(p, target.width, target.height)
        )
      );
    },
    toggleCrop,
    resetCrop: () => selectedPage && setFrames((prev) => updatePage(prev, selectedPage.page.id, (p) => ({ ...p, crop: undefined }))),
    adjust: (updates) =>
      selectedPage &&
      setFrames((prev) => updatePage(prev, selectedPage.page.id, (p) => ({ ...p, adjust: { ...(p.adjust ?? NO_ADJUSTMENTS), ...updates } }))),
    resetAdjust: () => selectedPage && setFrames((prev) => updatePage(prev, selectedPage.page.id, (p) => ({ ...p, adjust: undefined }))),
    exportPdf: exportSelectionPdf,
    exportPng: exportSelectionPng,
    exportAll: () => exportFrames(frames),
    editObjects: () => selectedPage && enterObjectMode(selectedPage.page.id),
    resetEdits: () => {
      const pageId = objectMode?.pageId ?? selectedPage?.page.id;
      if (!pageId) return;
      setFrames((prev) => updatePage(prev, pageId, (p) => ({ ...p, edits: undefined })));
      if (objectMode) setObjectMode({ ...objectMode, selected: null });
    },
    exitObjectMode: () => setObjectMode(null),
    objectPosition: ({ x, y }) => {
      if (!selectedObject) return;
      const dx = x === undefined ? 0 : x - selectedObject.rect.x;
      const dy = y === undefined ? 0 : y - selectedObject.rect.y;
      editObject((e) => ({ ...e, dx: (e.dx ?? 0) + dx, dy: (e.dy ?? 0) + dy }));
    },
    objectColor: (color) => editObject((e) => ({ ...e, color })),
    objectText: (text) => editObject((e) => ({ ...e, text })),
    deleteObject,
    resetObject: () => editObject(() => ({})),
  };

  const openImagePicker = () => imageInputRef.current?.click();

  /**
   * Places a picture as an annotation, Figma-style: on the selected page (or the page in the middle of the view),
   * sized to sit comfortably on it; otherwise in the middle of the view.
   */
  const placeImage = async (blob: Blob, name: string, kind: "image" | "signature") => {
    const images = imagesRef.current;
    if (!images) return;
    const file = blob instanceof File ? blob : new File([blob], name, { type: blob.type || "image/png" });
    let added: { id: string; width: number; height: number };
    try {
      added = await images.add(file);
    } catch {
      toast.error(`Couldn't read ${name}`, { description: "Use a PNG, JPG, WebP or GIF image." });
      return;
    }
    const center = { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 };
    const target =
      (selectedPage ? pageLayoutById(selectedPage.page.id) : null) ??
      layouts.flatMap((l) => l.pages).find((pl) => rectContains(pl.rect, center)) ??
      null;
    const maxWidth = target ? target.rect.width * (kind === "signature" ? 0.3 : 0.5) : Math.min(480, viewport.width * 0.4);
    const fit = Math.min(1, maxWidth / added.width);
    const width = added.width * fit;
    const height = added.height * fit;
    const anchor =
      target && !rectContains(target.rect, center)
        ? { x: target.rect.x + target.rect.width / 2, y: target.rect.y + target.rect.height / 2 }
        : center;
    let x = anchor.x - width / 2;
    let y = anchor.y - height / 2;
    if (target) {
      const { rect } = target;
      x = clamp(x, rect.x, rect.x + rect.width - width);
      y = clamp(y, rect.y, rect.y + rect.height - height);
    }
    const element: ImageElement = {
      id: nanoid(),
      type: "image",
      imageId: added.id,
      x,
      y,
      width,
      height,
      angle: 0,
      strokeColor: "transparent",
      fillColor: "transparent",
      strokeWidth: 0,
      strokeStyle: "solid",
      sloppiness: "architect",
      opacity: 1,
      isDeleted: false,
    };
    setElements((prev) => [...prev, attachToPage(element)]);
    setSelectedIds(new Set([element.id]));
    setDocSelection(null);
    setActiveTool("selection");
  };

  const closeContextMenu = useCallback(() => setContextMenu(null), []);

  /** Right-click selects what's under the pointer (like Figma), then the menu acts on that selection. */
  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    if (textEdit) commitTextEdit();
    const point = getCanvasPoint(e);
    const position = { x: e.clientX, y: e.clientY };
    const element = getElementAtPosition(elements, point.x, point.y);
    if (element) {
      if (!selectedIds.has(element.id)) setSelectedIds(new Set([element.id]));
      setDocSelection(null);
      setContextMenu({ ...position, kind: "elements" });
      return;
    }
    setSelectedIds(new Set());
    const label = hitTestFrameLabel(layouts, point, zoom);
    const hit: DocSelection = label ? { kind: "frame", frameId: label.frame.id } : hitTestFrames(layouts, point, zoom);
    // Right-clicking inside a multi-page selection keeps it.
    if (!(hit?.kind === "page" && multiPage && selectedPageIds(docSelection).includes(hit.pageId))) setDocSelection(hit);
    setContextMenu({ ...position, kind: hit?.kind ?? "canvas" });
  };

  const copyToClipboard = () => {
    if (copySelection()) void navigator.clipboard?.writeText(CLIPBOARD_MARKER).catch(() => {});
  };

  const movePageTo = (frameId: string | null) => {
    if (!selectedPage) return;
    const { page, frame, index } = selectedPage;
    if (multiPage) {
      const target = frameId ? frames.find((f) => f.id === frameId) : null;
      const to = target ? { frameId: target.id, index: target.pages.length } : { newFrameAt: nextFramePosition(layouts), name: pageSelectionName };
      const result = movePages(frames, selectedPageIds(docSelection), to);
      setFrames(result.frames);
      toast.success(`Moved ${result.pages.length} pages to ${target?.name ?? "a new PDF"}`);
      return;
    }
    if (frameId) {
      const target = frames.find((f) => f.id === frameId);
      if (!target) return;
      setFrames((prev) => movePage(prev, page.id, { frameId, index: target.pages.length }));
      setDocSelection({ kind: "page", frameId, pageId: page.id });
      toast.success(`Moved page to ${target.name}`);
    } else {
      setFrames((prev) => movePage(prev, page.id, { newFrameAt: nextFramePosition(layouts), name: `${frame.name} - page ${index + 1}` }));
      setDocSelection({ kind: "page", frameId: "", pageId: page.id });
    }
  };

  const mergeFrameInto = (sourceId: string, targetId: string) => {
    const source = frames.find((f) => f.id === sourceId);
    const target = frames.find((f) => f.id === targetId);
    if (!source || !target) return;
    setFrames((prev) =>
      prev.filter((f) => f.id !== sourceId).map((f) => (f.id === targetId ? { ...f, pages: [...f.pages, ...source.pages] } : f))
    );
    setDocSelection({ kind: "frame", frameId: targetId });
    toast.success(`Merged ${source.name} into ${target.name}`, { description: `${target.pages.length + source.pages.length} pages` });
  };

  const addPageEntries = (): MenuEntry[] => [
    { label: "Blank page", onSelect: () => addBlankPage() },
    ...PAGE_TEMPLATES.map((t) => ({ label: `${t.label} page`, onSelect: () => addBlankPage(t.id) })),
  ];

  const contextMenuItems = (kind: ContextMenuKind): MenuEntry[] => {
    if (kind === "add-page" && selectedFrame) {
      const last = selectedFrame.pages[selectedFrame.pages.length - 1];
      const size = nextPageSize(last);
      return [
        { label: "Blank page", shortcut: `${size.width}×${size.height}`, onSelect: () => addBlankPage() },
        ...addPageEntries().slice(1),
        "separator",
        ...(last
          ? [
              {
                label: "Duplicate last page",
                onSelect: () => {
                  const copy = clonePage(last);
                  setFrames((prev) => insertPages(prev, selectedFrame.id, selectedFrame.pages.length, [copy]));
                  cloneAnnotations(new Map([[last.id, copy.id]]));
                  setDocSelection({ kind: "page", frameId: selectedFrame.id, pageId: copy.id });
                },
              },
            ]
          : []),
        { label: "Insert pages from file…", onSelect: () => openFilePicker() },
      ];
    }
    if (kind === "page" && selectedPage) {
      const others = multiPage ? frames : frames.filter((f) => f.id !== selectedPage.frame.id);
      const what = multiPage ? `${pageSelection.length} pages` : "page";
      return [
        { label: "Rotate right", shortcut: "Shift+R", onSelect: () => rotateSelection(90) },
        { label: "Rotate left", shortcut: "Shift+Alt+R", onSelect: () => rotateSelection(-90) },
        ...(multiPage
          ? []
          : [
              { label: cropPageId === selectedPage.page.id ? "Finish crop" : "Crop", shortcut: "Enter", onSelect: toggleCrop },
              ...(selectedPage.page.crop ? [{ label: "Reset crop", onSelect: docActions.resetCrop }] : []),
            ]),
        "separator",
        { label: "Copy", shortcut: "Ctrl+C", onSelect: copyToClipboard },
        { label: "Duplicate", shortcut: "Ctrl+D", onSelect: duplicateSelection },
        ...(multiPage ? [] : [{ label: "Insert page after", submenu: addPageEntries() }]),
        { label: multiPage ? `New PDF from ${what}` : "New PDF from page", onSelect: newPdfFromSelection },
        {
          label: "Move to",
          submenu: [
            ...others.map((f) => ({ label: f.name, onSelect: () => movePageTo(f.id) })),
            ...(others.length > 0 ? (["separator"] as const) : []),
            { label: "New PDF", onSelect: () => movePageTo(null) },
          ],
        },
        "separator",
        { label: `Export ${what} as PDF`, onSelect: exportSelectionPdf },
        { label: `Export ${what} as PNG`, onSelect: () => exportSelectionPng(2) },
        "separator",
        { label: `Delete ${what}`, shortcut: "Del", danger: true, onSelect: deleteSelection },
      ];
    }
    if (kind === "frame" && selectedFrame) {
      const frame = selectedFrame;
      return [
        { label: "Rename", shortcut: "F2", onSelect: () => setEditingFrameId(frame.id) },
        { label: "Duplicate", shortcut: "Ctrl+D", onSelect: duplicateSelection },
        {
          label: "Merge into",
          submenu: frames.filter((f) => f.id !== frame.id).map((f) => ({ label: f.name, onSelect: () => mergeFrameInto(frame.id, f.id) })),
        },
        { label: "Add page", submenu: addPageEntries() },
        { label: "Rotate all pages", shortcut: "Shift+R", onSelect: () => rotateSelection(90) },
        {
          label: "Zoom to PDF",
          shortcut: "Shift+2",
          onSelect: () => {
            const layout = layouts.find((l) => l.frame.id === frame.id);
            if (layout) zoomToBounds(frameBoxWithLabel(layout, zoom));
          },
        },
        "separator",
        { label: "Copy", shortcut: "Ctrl+C", onSelect: copyToClipboard },
        { label: "Export as PDF", shortcut: "Ctrl+Shift+E", onSelect: exportSelectionPdf },
        { label: "Export pages as PNG", onSelect: () => exportSelectionPng(2) },
        "separator",
        { label: "Delete PDF", shortcut: "Del", danger: true, onSelect: deleteSelection },
      ];
    }
    if (kind === "elements" && selectedElements.length > 0) {
      const [only] = selectedElements;
      const flip = (axis: "h" | "v") => {
        const around = getCommonBounds(selectedElements);
        updateSelected((el) => flipElement(el, axis, around));
      };
      return [
        ...(selectedElements.length === 1 && only.type === "text" ? [{ label: "Edit text", shortcut: "Enter", onSelect: () => startTextEdit(only, false) }] : []),
        { label: "Copy", shortcut: "Ctrl+C", onSelect: copyToClipboard },
        {
          label: "Cut",
          shortcut: "Ctrl+X",
          onSelect: () => {
            copyToClipboard();
            deleteSelection();
          },
        },
        { label: "Duplicate", shortcut: "Ctrl+D", onSelect: duplicateSelection },
        "separator",
        { label: "Bring to front", shortcut: "Ctrl+Shift+]", onSelect: () => reorderElements("front") },
        { label: "Bring forward", shortcut: "Ctrl+]", onSelect: () => reorderElements("forward") },
        { label: "Send backward", shortcut: "Ctrl+[", onSelect: () => reorderElements("backward") },
        { label: "Send to back", shortcut: "Ctrl+Shift+[", onSelect: () => reorderElements("back") },
        "separator",
        { label: "Flip horizontal", shortcut: "Shift+H", onSelect: () => flip("h") },
        { label: "Flip vertical", shortcut: "Shift+V", onSelect: () => flip("v") },
        "separator",
        { label: "Delete", shortcut: "Del", danger: true, onSelect: deleteSelection },
      ];
    }
    return [
      {
        label: "Paste",
        shortcut: "Ctrl+V",
        onSelect: () => {
          if (clipboardRef.current) pasteClipboard();
          else toast("Nothing copied yet", { description: "Ctrl+V also pastes files, images and text from other apps." });
        },
      },
      { label: "Open files...", shortcut: "Ctrl+O", onSelect: openFilePicker },
      { label: "Save to file...", shortcut: "Ctrl+S", onSelect: () => void saveProjectFile() },
      "separator",
      {
        label: "Select all",
        shortcut: "Ctrl+A",
        onSelect: () => {
          setDocSelection(null);
          setSelectedIds(new Set(elements.map((el) => el.id)));
        },
      },
      { label: "Zoom to fit", shortcut: "Shift+1", onSelect: zoomToFit },
      { label: "Keyboard shortcuts", shortcut: "?", onSelect: () => setShortcutsOpen(true) },
    ];
  };

  // Keyboard and clipboard handlers read the latest render's state through this ref.
  const latest = {
    selectedIds,
    selectedElements,
    elements,
    docSelection,
    selectedFrame,
    selectedPage,
    cropPageId,
    undo,
    redo,
    deleteSelection,
    copySelection,
    pasteClipboard,
    duplicateSelection,
    nudge,
    reorderElements,
    rotateSelection,
    toggleCrop,
    exportSelectionPdf,
    importFiles,
    handleZoomAction,
    zoomAround,
    zoomToBounds,
    selectionBounds,
    openFilePicker,
    openImagePicker,
    openFind,
    zoom,
    objectMode,
    deleteObject,
    moveObject,
    signatureOpen,
    saveProjectFile,
    editSelectedText: () => {
      const [only] = selectedElements;
      if (selectedElements.length !== 1 || only.type !== "text") return false;
      startTextEdit(only, false);
      return true;
    },
    pasteText: (text: string) => {
      const center = { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 };
      const element = newTextElement(center, text);
      const placed = { ...element, x: center.x - element.width / 2, y: center.y - element.height / 2 };
      setElements((prev) => [...prev, attachToPage({ ...placed, strokeColor: inkFor(center, placed.strokeColor) })]);
      setSelectedIds(new Set([placed.id]));
      setDocSelection(null);
    },
    handleFlip: (axis: "h" | "v") => {
      if (selectedElements.length === 0) return;
      const around = getCommonBounds(selectedElements);
      updateSelected((el) => flipElement(el, axis, around));
    },
  };
  const latestRef = useRef(latest);
  useLayoutEffect(() => {
    latestRef.current = latest;
  });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      const s = latestRef.current;
      if (s.signatureOpen) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (s.objectMode) {
        const picked = s.objectMode.selected != null;
        if (e.key === "Escape") {
          e.preventDefault();
          setObjectMode(picked ? { ...s.objectMode, selected: null } : null);
          return;
        }
        if (picked && (e.key === "Delete" || e.key === "Backspace")) {
          e.preventDefault();
          s.deleteObject();
          return;
        }
        if (picked && e.key.startsWith("Arrow")) {
          e.preventDefault();
          const step = (e.shiftKey ? 10 : 1) / s.zoom;
          s.moveObject(e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0, e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0);
          return;
        }
      }

      if (e.key === " ") {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && key === "y") {
        e.preventDefault();
        s.redo();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (s.deleteSelection()) e.preventDefault();
        return;
      }
      if (e.key === "Escape") {
        if (s.cropPageId) {
          setCropTemporary(false);
          setCropPageId(null);
          return;
        }
        setSelectedIds(new Set());
        setDocSelection(null);
        setMenuOpen(false);
        return;
      }
      if (e.key === "Enter") {
        if (s.editSelectedText()) {
          e.preventDefault();
          return;
        }
        if (s.cropPageId) {
          setCropPageId(null);
        } else if (e.shiftKey && s.docSelection?.kind === "page") {
          setDocSelection({ kind: "frame", frameId: s.docSelection.frameId });
        } else if (s.selectedPage) {
          s.toggleCrop();
        } else if (s.selectedFrame?.pages[0]) {
          setDocSelection({ kind: "page", frameId: s.selectedFrame.id, pageId: s.selectedFrame.pages[0].id });
        }
        e.preventDefault();
        return;
      }
      if (e.key.startsWith("Arrow")) {
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        if (s.selectedIds.size > 0 || s.docSelection) {
          e.preventDefault();
          s.nudge(dx, dy);
        }
        return;
      }

      if (mod && key === "o") {
        e.preventDefault();
        s.openFilePicker();
        return;
      }
      if (mod && key === "f") {
        e.preventDefault();
        s.openFind();
        return;
      }
      if (mod && key === "s") {
        e.preventDefault();
        void s.saveProjectFile();
        return;
      }
      if (mod && e.shiftKey && key === "e") {
        e.preventDefault();
        s.exportSelectionPdf();
        return;
      }
      if (mod && key === "d") {
        e.preventDefault();
        s.duplicateSelection();
        return;
      }
      if (mod && (key === "r" || e.key === "F2") && s.selectedFrame) {
        e.preventDefault();
        setDocSelection({ kind: "frame", frameId: s.selectedFrame.id });
        setEditingFrameId(s.selectedFrame.id);
        return;
      }
      if (e.key === "F2" && s.selectedFrame) {
        e.preventDefault();
        setEditingFrameId(s.selectedFrame.id);
        return;
      }
      if (mod && e.key === "\\") {
        e.preventDefault();
        setSidebarOpen((open) => !open);
        return;
      }
      if (mod && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        s.handleZoomAction("in");
        return;
      }
      if (mod && e.key === "-") {
        e.preventDefault();
        s.handleZoomAction("out");
        return;
      }
      if (mod && e.key === "0") {
        e.preventDefault();
        s.handleZoomAction("reset");
        return;
      }
      if (mod && (e.key === "]" || e.key === "[")) {
        e.preventDefault();
        const forward = e.key === "]";
        s.reorderElements(e.shiftKey ? (forward ? "front" : "back") : forward ? "forward" : "backward");
        return;
      }
      if (mod && key === "a") {
        e.preventDefault();
        setDocSelection(null);
        setSelectedIds(new Set(s.elements.map((el) => el.id)));
        return;
      }
      if (e.shiftKey && !mod) {
        if (e.code === "Digit0") {
          e.preventDefault();
          s.zoomAround(1);
          return;
        }
        if (e.code === "Digit1") {
          e.preventDefault();
          s.handleZoomAction("fit");
          return;
        }
        if (e.code === "Digit2") {
          e.preventDefault();
          const bounds = s.selectionBounds();
          if (bounds) s.zoomToBounds(bounds, 4);
          return;
        }
        if (e.code === "KeyR") {
          e.preventDefault();
          s.rotateSelection(e.altKey ? -90 : 90);
          return;
        }
        if (e.code === "KeyH" || e.code === "KeyV") {
          e.preventDefault();
          s.handleFlip(e.code === "KeyH" ? "h" : "v");
          return;
        }
      }
      if (e.key === "?" || (mod && e.key === "/")) {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (mod || e.altKey || e.shiftKey) return;

      if (key === "i") {
        s.openImagePicker();
        return;
      }
      if (key === "s") {
        setSignatureOpen(true);
        return;
      }
      const tool = TOOLS.find((t) => t.shortcut.toLowerCase() === key);
      if (tool) setActiveTool(tool.type);
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === " ") setSpacePressed(false);
    };
    const handleCopy = (e: ClipboardEvent, cut: boolean) => {
      if (isEditableTarget(e.target) || window.getSelection()?.toString()) return;
      const s = latestRef.current;
      if (!s.copySelection()) return;
      e.preventDefault();
      e.clipboardData?.setData("text/plain", CLIPBOARD_MARKER);
      if (cut) s.deleteSelection();
    };
    const onCopy = (e: ClipboardEvent) => handleCopy(e, false);
    const onCut = (e: ClipboardEvent) => handleCopy(e, true);
    const onPaste = (e: ClipboardEvent) => {
      if (isEditableTarget(e.target)) return;
      const s = latestRef.current;
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length > 0) {
        e.preventDefault();
        void s.importFiles(files);
        return;
      }
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (text === CLIPBOARD_MARKER || (!text && clipboardRef.current)) {
        e.preventDefault();
        s.pasteClipboard();
      } else if (text.trim()) {
        e.preventDefault();
        s.pasteText(text.replace(/\r\n/g, "\n"));
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("copy", onCopy);
    window.addEventListener("cut", onCut);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("copy", onCopy);
      window.removeEventListener("cut", onCut);
      window.removeEventListener("paste", onPaste);
    };
  }, []);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (menuOpen && !target.closest(".main-menu-container")) setMenuOpen(false);
    };
    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, [menuOpen]);

  // Keep the page from scrolling/zooming while the wheel is used on the canvas.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const preventDefault = (e: WheelEvent) => e.preventDefault();
    canvas.addEventListener("wheel", preventDefault, { passive: false });
    return () => canvas.removeEventListener("wheel", preventDefault);
  }, []);

  const resetCanvas = () => {
    setElements([]);
    setFrames([]);
    setSelectedIds(new Set());
    setDocSelection(null);
    setCropPageId(null);
    setMenuOpen(false);
  };

  const objectPageLabel = objectModePage ? `${objectModePage.frame.name} · page ${objectModePage.index + 1}` : "";
  const objectEditCount = Object.keys(objectModePage?.page.edits ?? {}).length;
  const documentInfo: DocumentInfo | null = useMemo(() => {
    if (objectMode && selectedObject) {
      const r = selectedObject.rect;
      return {
        kind: "object",
        label: OBJECT_LABELS[selectedObject.kind],
        pageLabel: objectPageLabel,
        x: Math.round(r.x * 10) / 10,
        y: Math.round(r.y * 10) / 10,
        width: Math.round(r.width * 10) / 10,
        height: Math.round(r.height * 10) / 10,
        text: selectedObject.kind === "text" ? (selectedObject.text ?? "") : null,
        fontSize: selectedObject.fontSize ?? null,
        color: selectedObject.kind === "text" || selectedObject.kind === "path" ? (selectedObject.color ?? "#000000") : null,
        edited: selectedObject.edited,
        index: selectedObject.index,
      };
    }
    if (objectMode) {
      return { kind: "object-mode", pageLabel: objectPageLabel, objectCount: loadedObjects ? shownObjects.length : null, editCount: objectEditCount };
    }
    if (!docSelection) return null;
    const layout = layouts.find((l) => l.frame.id === docSelection.frameId);
    if (!layout) return null;
    if (docSelection.kind === "frame") {
      return { kind: "frame", name: layout.frame.name, pageCount: layout.frame.pages.length, bounds: layout.box };
    }
    const index = layout.frame.pages.findIndex((p) => p.id === docSelection.pageId);
    const page = layout.frame.pages[index];
    if (!page) return null;
    const size = pageDisplaySize(page);
    return {
      kind: "page",
      frameName: layout.frame.name,
      index,
      total: layout.frame.pages.length,
      width: size.width,
      height: size.height,
      scale: page.scale,
      rotation: page.rotation,
      cropped: Boolean(page.crop),
      cropping: cropPageId === page.id,
      sizeLabel: describePageSize(size.width, size.height),
      contentType: page.content.type,
      template: page.content.type === "blank" ? page.content.template ?? null : null,
      adjust: page.adjust ?? NO_ADJUSTMENTS,
      selectedCount: selectedPageIds(docSelection).length,
      editCount: Object.keys(page.edits ?? {}).length,
    };
  }, [docSelection, layouts, cropPageId, objectMode, selectedObject, objectPageLabel, loadedObjects, shownObjects, objectEditCount]);

  const focusFrame = useCallback(
    (frameId: string) => {
      const layout = layouts.find((l) => l.frame.id === frameId);
      if (!layout) return;
      setSelectedIds(new Set());
      setDocSelection({ kind: "frame", frameId });
      zoomToBounds(frameBoxWithLabel(layout, zoom));
    },
    [layouts, zoom, zoomToBounds]
  );

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const point = getCanvasPoint(e);
    const count = e.dataTransfer.items?.length ?? 1;
    if (!fileDrag || Math.abs(fileDrag.point.x - point.x) * zoom > 1 || Math.abs(fileDrag.point.y - point.y) * zoom > 1) {
      setFileDrag({ point, count });
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const point = getCanvasPoint(e);
    const target = findInsertionTarget(layouts, point, zoom);
    setFileDrag(null);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) void importFiles(files, target ? { point, target: { frameId: target.frameId, index: target.index } } : { point });
  };

  const openCollaboration = () => router.push("/tools/collaborate-share");

  const exportImages = useCallback(
    (settings: ExportSetting[], targets: CanvasElement[], name: string) => {
      if (targets.length === 0) {
        toast("Nothing to export yet", { description: "Draw something on the canvas first." });
        return;
      }
      const inked = targets.map((el) => (el.pageId || (el.type === "text" && el.note) ? el : themedInk(el, theme)));
      void exportElementsAsImages(inked, settings, name, shownBg);
    },
    [shownBg, theme]
  );

  const selectionInfo: SelectionInfo | null = useMemo(() => {
    if (selectedElements.length === 0) return null;
    const first = selectedElements[0];
    const single = selectedElements.length === 1;
    return {
      label: single ? ELEMENT_LABELS[first.type] : "Selection",
      count: selectedElements.length,
      bounds: getCommonBounds(selectedElements),
      angle: single ? toDegrees(first.angle) : 0,
      opacity: Math.round(first.opacity * 100),
      cornerRadius: single && first.type === "rectangle" ? Math.round(getCornerRadius(first)) : null,
      fill: first.fillColor,
      stroke: first.strokeColor,
      strokeWidth: first.strokeWidth,
      strokeStyle: first.strokeStyle,
      shadow: Boolean(first.shadow),
    };
  }, [selectedElements]);

  const handlePosition = useCallback(
    ({ x, y }: { x?: number; y?: number }) => {
      const bounds = getCommonBounds(selectedElements);
      const dx = x === undefined ? 0 : x - bounds.x;
      const dy = y === undefined ? 0 : y - bounds.y;
      updateSelected((el) => translateElement(el, dx, dy));
    },
    [selectedElements, updateSelected]
  );

  const handleAlign = useCallback(
    (kind: AlignKind) => {
      const aligned = new Map(alignElements(selectedElements, kind).map((el) => [el.id, el]));
      setElements((prev) => prev.map((el) => aligned.get(el.id) ?? el));
    },
    [selectedElements]
  );

  const editingLayout = editingFrameId ? layouts.find((l) => l.frame.id === editingFrameId) : null;
  const commitRename = (value: string) => {
    const name = value.trim();
    if (editingFrameId && name) setFrames((prev) => prev.map((f) => (f.id === editingFrameId && f.name !== name ? { ...f, name } : f)));
    setEditingFrameId(null);
  };
  const panelMode = {
    text: activeTool === "text" || activeTool === "note" || textEdit !== null || selectedElements.some((el) => el.type === "text"),
    shape: SHAPE_TOOLS.has(activeTool) || selectedElements.some((el) => el.type !== "text" && el.type !== "image"),
    note: activeTool === "note" || !!textEdit?.element.note || selectedElements.some((el) => el.type === "text" && el.note),
  };
  const showShapePanel = panelMode.text || panelMode.shape;
  const canvasTool = spacePressed || isPanning ? "hand" : activeTool;
  const isEmpty = frames.length === 0 && elements.length === 0 && !fileDrag;
  const showCropBar = cropPageId !== null && !cropTemporary && !isDrawing;

  return (
    <div className="editor-root" data-theme={theme}>
      <div
        ref={containerRef}
        className="excalidraw-container"
        data-tool={canvasTool}
        data-room-id={roomId}
        onDragOver={handleDragOver}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFileDrag(null);
        }}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={`application/pdf,.pdf,image/png,image/jpeg,image/webp,image/gif,image/avif,${PROJECT_EXTENSION}`}
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length > 0) void importFiles(files);
          }}
        />
        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void placeImage(file, file.name, "image");
          }}
        />
        {signatureOpen && (
          <SignatureDialog
            onClose={() => setSignatureOpen(false)}
            onInsert={(png) => {
              setSignatureOpen(false);
              void placeImage(png, "signature.png", "signature");
            }}
          />
        )}
        <canvas
          ref={canvasRef}
          className="excalidraw-canvas"
          style={hoverCursor && !isPanning ? { cursor: hoverCursor } : pageDrag ? { cursor: "grabbing" } : undefined}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onDoubleClick={handleDoubleClick}
          onContextMenu={handleContextMenu}
          onWheel={handleWheel}
        />

        {find.open && (
          <FindBar
            query={find.query}
            onQuery={(query) => {
              setFind((f) => ({ ...f, query }));
              setFindIndex(0);
            }}
            count={findCount}
            index={findActive}
            onStep={stepFind}
            onClose={() => {
              setFind((f) => ({ ...f, open: false }));
              revealedQueryRef.current = "";
            }}
            focusSignal={find.focus}
            onCopy={() => {
              const hit = findHits[findActive];
              if (!hit) return;
              void navigator.clipboard.writeText(hit.text);
              toast.success("Copied match");
            }}
          />
        )}

        {contextMenu && (
          <ContextMenu
            key={`${contextMenu.x},${contextMenu.y},${contextMenu.kind}`}
            x={contextMenu.x}
            y={contextMenu.y}
            items={() => contextMenuItems(contextMenu.kind)}
            onClose={closeContextMenu}
          />
        )}

        {isEmpty && (
          <div className="welcome-hint" style={{ fontFamily: LABEL_FONT }}>
            <p className="welcome-hint__title">Drop PDFs or images anywhere</p>
            <p className="welcome-hint__sub">
              or <button onClick={openFilePicker}>open files</button> · paste with Ctrl+V
            </p>
            <p className="welcome-hint__keys">
              <kbd>Ctrl</kbd>+<kbd>O</kbd> open · <kbd>Ctrl</kbd>+<kbd>S</kbd> save · <kbd>?</kbd> shortcuts
            </p>
          </div>
        )}

        {editingLayout && (
          <input
            className="frame-rename"
            autoFocus
            defaultValue={editingLayout.frame.name}
            style={{
              left: (editingLayout.box.x + scrollX) * zoom,
              top: (editingLayout.box.y + scrollY) * zoom - 32,
              width: Math.max(160, Math.min(editingLayout.box.width * zoom, 360)),
              height: 28,
              fontFamily: LABEL_FONT,
              fontSize: 20,
            }}
            onFocus={(e) => e.target.select()}
            onBlur={(e) => commitRename(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename(e.currentTarget.value);
              if (e.key === "Escape") setEditingFrameId(null);
            }}
          />
        )}

        {showCropBar && (
          <div className="crop-bar Island">
            <span className="crop-bar__label">Drag the edges to crop · drag inside to reposition</span>
            <button onClick={() => setFrames((prev) => updatePage(prev, cropPageId, (p) => ({ ...p, crop: undefined })))}>Reset</button>
            <button className="crop-bar__done" onClick={() => setCropPageId(null)}>
              Done <kbd>Enter</kbd>
            </button>
          </div>
        )}

        <div className="main-menu-container">
          <button
            className="main-menu-trigger Island"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(!menuOpen);
            }}
            title="Menu"
          >
            <MenuIcon size={20} />
          </button>

          {menuOpen && (
            <div className="main-menu-dropdown Island">
              <button
                className="menu-item"
                onClick={() => {
                  openFilePicker();
                  setMenuOpen(false);
                }}
              >
                <PiFolderOpen size={16} />
                <span>Open...</span>
                <span className="menu-item__shortcut">Ctrl+O</span>
              </button>
              <button
                className="menu-item"
                onClick={() => {
                  void saveProjectFile();
                  setMenuOpen(false);
                }}
              >
                <PiFloppyDisk size={16} />
                <span>Save to file...</span>
                <span className="menu-item__shortcut">Ctrl+S</span>
              </button>
              <button
                className="menu-item"
                onClick={() => {
                  exportFrames(frames);
                  setMenuOpen(false);
                }}
              >
                <PiFilePdf size={16} />
                <span>Export PDFs...</span>
                <span className="menu-item__shortcut">Ctrl+Shift+E</span>
              </button>
              <button
                className="menu-item"
                onClick={() => {
                  exportImages([{ id: 0, scale: 2, format: "png" }], elements, "canvas");
                  setMenuOpen(false);
                }}
              >
                <PiImage size={16} />
                <span>Export drawing as image...</span>
              </button>
              <button className="menu-item" onClick={openCollaboration}>
                <PiUsers size={16} />
                <span>Live collaboration...</span>
              </button>
              <button className="menu-item" onClick={resetCanvas}>
                <PiTrash size={16} />
                <span>Reset the canvas</span>
              </button>

              <div className="menu-separator" />

              <Link className="menu-item" href="/dashboard">
                <PiSquaresFour size={16} />
                <span>Hell Yeah PDF</span>
              </Link>
              <a className="menu-item" href={GITHUB_URL} target="_blank" rel="noreferrer">
                <PiGithubLogo size={16} />
                <span>GitHub</span>
              </a>
              <button
                className="menu-item"
                onClick={() => {
                  setShortcutsOpen(true);
                  setMenuOpen(false);
                }}
              >
                <PiQuestion size={16} />
                <span>Help</span>
                <span className="menu-item__shortcut">?</span>
              </button>

              <div className="menu-separator" />

              <div className="menu-section">
                <label className="menu-section__label">Canvas background</label>
                <div className="menu-color-picker">
                  {canvasBgPresets(theme).map((color) => (
                    <button
                      key={color}
                      className={`color-swatch color-swatch--canvas ${shownBg === color ? "color-swatch--selected" : ""}`}
                      style={{ backgroundColor: color }}
                      onClick={() => setCanvasBgColor(color)}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {showShapePanel && (
          <ShapePropertiesPanel style={style} mode={panelMode} fonts={fonts} onAddFont={addFont} onChange={handleStyleChange} />
        )}

        {textEdit && (
          <textarea
            className="text-editor"
            autoFocus
            spellCheck={false}
            value={textEdit.element.text}
            style={{
              left: (textEdit.element.x + scrollX) * zoom,
              top: (textEdit.element.y + scrollY) * zoom,
              width: textEdit.element.note ? textEdit.element.width * zoom : Math.max(textEdit.element.width, textEdit.element.fontSize) * zoom + 8,
              height: textEdit.element.note ? textEdit.element.height * zoom : textEdit.element.height * zoom + 4,
              font: `${textEdit.element.fontSize * zoom}px ${textEdit.element.fontFamily}`,
              lineHeight: LINE_HEIGHT,
              color: textEdit.element.strokeColor,
              opacity: textEdit.element.opacity,
              textAlign: textEdit.element.textAlign,
              ...(textEdit.element.note && {
                padding: NOTE_PADDING * zoom,
                boxSizing: "border-box" as const,
                background: textEdit.element.fillColor,
                boxShadow: "0 4px 12px rgba(0, 0, 0, 0.22)",
              }),
            }}
            onChange={(e) => {
              const text = e.target.value;
              setTextEdit((edit) => (edit ? { ...edit, element: fitText({ ...edit.element, text }) } : edit));
            }}
            onBlur={commitTextEdit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
                e.preventDefault();
                commitTextEdit();
              }
            }}
          />
        )}

        <div className="App-toolbar-container">
          <div className="Island">
            <div className="App-toolbar">
              <button
                className={`ToolIcon ${isLocked ? "ToolIcon--selected" : ""}`}
                onClick={() => setIsLocked(!isLocked)}
                title={isLocked ? "Unlock" : "Lock"}
              >
                <div className="ToolIcon__icon">{isLocked ? <LockIcon size={22} /> : <UnlockIcon size={22} />}</div>
              </button>

              <div className="App-toolbar__divider" />

              {TOOLS.map((tool) => (
                <button
                  key={tool.type}
                  className={`ToolIcon ${activeTool === tool.type ? "ToolIcon--selected" : ""} ${tool.fillable ? "fillable" : ""}`}
                  onClick={() => setActiveTool(tool.type)}
                  title={`${TOOL_LABELS[tool.type] ?? tool.type} (${tool.shortcut})`}
                >
                  <div className="ToolIcon__icon">
                    <tool.icon size={22} />
                  </div>
                  <span className="ToolIcon__keybinding">{tool.shortcut}</span>
                </button>
              ))}

              <div className="App-toolbar__divider" />

              <button className="ToolIcon" onClick={openImagePicker} title="Insert image (I)">
                <div className="ToolIcon__icon">
                  <PiImage size={21} />
                </div>
                <span className="ToolIcon__keybinding">I</span>
              </button>
              <button className="ToolIcon" onClick={() => setSignatureOpen(true)} title="Signature (S)">
                <div className="ToolIcon__icon">
                  <PiSignature size={21} />
                </div>
                <span className="ToolIcon__keybinding">S</span>
              </button>
            </div>
          </div>
          <p className="App-toolbar__hint">
            {objectMode ? (
              <>
                Editing the PDF: click text, images or shapes to select, drag to move, <kbd>Del</kbd> removes, <kbd>Esc</kbd> to finish
              </>
            ) : docSelection?.kind === "page" && !cropPageId ? (
              <>
                Double-click to edit its text and objects, <kbd>Ctrl</kbd>+drag a handle to crop, <kbd>Enter</kbd> for crop mode
              </>
            ) : (
              <>
                To move canvas, hold <kbd>Scroll wheel</kbd> or <kbd>Space</kbd> while dragging, or use the hand tool
              </>
            )}
          </p>
        </div>

        <div className="layer-ui__wrapper__top-right">
          {!sidebarOpen && (
            <button className="excalidraw-share" onClick={openCollaboration}>
              Share
            </button>
          )}
          <button
            className={`default-sidebar-trigger ${sidebarOpen ? "default-sidebar-trigger--active" : ""}`}
            onClick={() => setSidebarOpen((open) => !open)}
            title={sidebarOpen ? "Hide design panel (Ctrl+\\)" : "Show design panel (Ctrl+\\)"}
            aria-pressed={sidebarOpen}
          >
            <SidebarIcon size={20} />
          </button>
        </div>

        <div className="App-bottom-bar">
          <div className="Island">
            <div className="zoom-actions">
              <button className="zoom-button" onClick={() => handleZoomAction("out")} title="Zoom out">
                <ZoomOutIcon size={18} />
              </button>
              <button className="zoom-button zoom-value" onClick={() => handleZoomAction("reset")} title="Reset zoom">
                {Math.round(zoom * 100)}%
              </button>
              <button className="zoom-button" onClick={() => handleZoomAction("in")} title="Zoom in">
                <ZoomInIcon size={18} />
              </button>
            </div>
          </div>
        </div>

        <div className="help-icon">
          <button title="Keyboard shortcuts (?)" onClick={() => setShortcutsOpen(true)}>
            ?
          </button>
        </div>
      </div>

      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}

      {sidebarOpen && (
        <DesignSidebar
          zoom={zoom}
          onZoom={handleZoomAction}
          onShare={openCollaboration}
          selection={selectionInfo}
          documentInfo={documentInfo}
          pdfs={frames.map((f) => ({ id: f.id, name: f.name, pageCount: f.pages.length }))}
          onFocusPdf={focusFrame}
          onOpenPdfs={openFilePicker}
          docActions={docActions}
          onPosition={handlePosition}
          onResize={(size) => updateSelected((el) => resizeElement(el, size))}
          onRotate={(degrees) => updateSelected((el) => ({ ...el, angle: ((degrees % 360) * Math.PI) / 180 }))}
          onFlip={latest.handleFlip}
          onAlign={handleAlign}
          onOpacity={(opacity) => handleStyleChange({ opacity })}
          onCornerRadius={(radius) =>
            updateSelected((el) =>
              el.type === "rectangle" ? { ...el, edgeStyle: radius > 0 ? "round" : "sharp", cornerRadius: radius } : el
            )
          }
          onFill={(color) => handleStyleChange({ backgroundColor: color })}
          onStroke={({ color, width, style: strokeStyle }) => {
            if (color !== undefined) handleStyleChange({ strokeColor: color });
            if (strokeStyle !== undefined) handleStyleChange({ strokeStyle });
            if (width !== undefined) updateSelected((el) => ({ ...el, strokeWidth: width }));
          }}
          onShadow={(shadow) => updateSelected((el) => ({ ...el, shadow }))}
          canvasBgColor={shownBg}
          onCanvasBgChange={setCanvasBgColor}
          theme={theme}
          onExport={(settings) =>
            selectedElements.length > 0
              ? exportImages(settings, selectedElements, selectionInfo?.label.toLowerCase() ?? "selection")
              : exportImages(settings, elements, "canvas")
          }
        />
      )}
    </div>
  );
}
