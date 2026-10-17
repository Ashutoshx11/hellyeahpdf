"use client";

import React, { useRef, useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PiGithubLogo, PiImage, PiQuestion, PiSquaresFour, PiTrash, PiUsers } from "react-icons/pi";
import "./styles.css";
import {
  SelectionIcon,
  HandIcon,
  RectangleIcon,
  DiamondIcon,
  EllipseIcon,
  ArrowIcon,
  LineIcon,
  FreedrawIcon,
  TextIcon,
  EraserIcon,
  LockIcon,
  UnlockIcon,
  ZoomInIcon,
  ZoomOutIcon,
  MenuIcon,
  SidebarIcon,
} from "./icons";
import type { CanvasElement, ElementType, Point } from "./types";
import { createElement, getElementAtPosition, updateElement } from "./elements";
import { getCornerRadius, renderElement } from "./renderer";
import { alignElements, flipElement, getCommonBounds, normalizeElement, resizeElement, translateElement } from "./transforms";
import ShapePropertiesPanel, { type ShapeStyle } from "./ShapePropertiesPanel";
import DesignSidebar, {
  CANVAS_BG_COLORS,
  type AlignKind,
  type ExportSetting,
  type SelectionInfo,
  type ZoomAction,
} from "./DesignSidebar";

type Tool =
  | "selection"
  | "hand"
  | "rectangle"
  | "diamond"
  | "ellipse"
  | "arrow"
  | "line"
  | "freedraw"
  | "text"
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
  { type: "text", icon: TextIcon, shortcut: "T" },
  { type: "eraser", icon: EraserIcon, shortcut: "E" },
];

const DRAWING_TOOLS = new Set<Tool>(["rectangle", "diamond", "ellipse", "arrow", "line", "freedraw", "text"]);

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 5;
const GITHUB_URL = "https://github.com/Ashutoshx7/hellyeahpdf";

const DEFAULT_STYLE: ShapeStyle = {
  strokeColor: "#ffffff",
  backgroundColor: "transparent",
  strokeWidth: 2,
  strokeStyle: "solid",
  sloppiness: "artist",
  edgeStyle: "round",
  opacity: 100,
};

const ELEMENT_LABELS: Record<ElementType, string> = {
  selection: "Selection",
  rectangle: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  arrow: "Arrow",
  freedraw: "Drawing",
  text: "Text",
};

const clampZoom = (z: number) => Math.min(Math.max(z, MIN_ZOOM), MAX_ZOOM);
const toDegrees = (radians: number) => ((Math.round((radians * 180) / Math.PI) % 360) + 360) % 360;

function styleFromElement(element: CanvasElement): ShapeStyle {
  const width = element.strokeWidth === 1 || element.strokeWidth === 4 ? element.strokeWidth : 2;
  return {
    strokeColor: element.strokeColor,
    backgroundColor: element.fillColor,
    strokeWidth: width,
    strokeStyle: element.strokeStyle,
    sloppiness: element.sloppiness,
    edgeStyle: element.type === "rectangle" ? element.edgeStyle : DEFAULT_STYLE.edgeStyle,
    opacity: Math.round(element.opacity * 100),
  };
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportElementsAsImages(
  elements: CanvasElement[],
  settings: ExportSetting[],
  name: string,
  background: string
) {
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
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);

  const [isDrawing, setIsDrawing] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [currentElement, setCurrentElement] = useState<CanvasElement | null>(null);
  const [startPoint, setStartPoint] = useState<Point | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 600 });

  const selectedElements = useMemo(() => elements.filter((el) => selectedIds.has(el.id)), [elements, selectedIds]);

  const updateSelected = useCallback(
    (update: (element: CanvasElement) => CanvasElement) => {
      setElements((prev) => prev.map((el) => (selectedIds.has(el.id) ? update(el) : el)));
    },
    [selectedIds]
  );

  const handleStyleChange = useCallback(
    (updates: Partial<ShapeStyle>) => {
      setStyle((prev) => ({ ...prev, ...updates }));
      const { backgroundColor, opacity, edgeStyle, ...rest } = updates;
      const shared: Partial<CanvasElement> = { ...rest };
      if (backgroundColor !== undefined) shared.fillColor = backgroundColor;
      if (opacity !== undefined) shared.opacity = opacity / 100;

      updateSelected((element) => {
        const updated = { ...element, ...shared } as CanvasElement;
        if (updated.type === "rectangle" && edgeStyle !== undefined) {
          return { ...updated, edgeStyle, cornerRadius: undefined };
        }
        return updated;
      });
    },
    [updateSelected]
  );

  const zoomAround = useCallback(
    (nextZoom: number, anchor?: Point) => {
      const target = clampZoom(nextZoom);
      const ax = anchor?.x ?? canvasSize.width / 2;
      const ay = anchor?.y ?? canvasSize.height / 2;
      setScrollX((sx) => sx + ax / target - ax / zoom);
      setScrollY((sy) => sy + ay / target - ay / zoom);
      setZoom(target);
    },
    [canvasSize, zoom]
  );

  const zoomToFit = useCallback(() => {
    if (elements.length === 0) {
      setZoom(1);
      setScrollX(0);
      setScrollY(0);
      return;
    }
    const bounds = getCommonBounds(elements);
    const padding = 80;
    const target = clampZoom(
      Math.min(
        (canvasSize.width - padding * 2) / Math.max(bounds.width, 1),
        (canvasSize.height - padding * 2) / Math.max(bounds.height, 1),
        1
      )
    );
    setZoom(target);
    setScrollX(canvasSize.width / target / 2 - (bounds.x + bounds.width / 2));
    setScrollY(canvasSize.height / target / 2 - (bounds.y + bounds.height / 2));
  }, [elements, canvasSize]);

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
    (e: React.MouseEvent | MouseEvent): Point => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      const x = (e.clientX - rect.left) / zoom - scrollX;
      const y = (e.clientY - rect.top) / zoom - scrollY;
      return { x, y };
    },
    [zoom, scrollX, scrollY]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvasSize.width * dpr;
    canvas.height = canvasSize.height * dpr;
    canvas.style.width = `${canvasSize.width}px`;
    canvas.style.height = `${canvasSize.height}px`;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = canvasBgColor;
    ctx.fillRect(0, 0, canvasSize.width, canvasSize.height);

    ctx.save();
    ctx.scale(zoom, zoom);
    ctx.translate(scrollX, scrollY);

    elements.forEach((el) => {
      renderElement(ctx, el, selectedIds.has(el.id));
    });

    if (currentElement) {
      renderElement(ctx, currentElement, false);
    }

    ctx.restore();
  }, [elements, currentElement, selectedIds, canvasSize, zoom, scrollX, scrollY, canvasBgColor]);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button === 1 || spacePressed || activeTool === "hand") {
        e.preventDefault();
        setIsPanning(true);
        return;
      }
      if (isLocked || e.button !== 0) return;
      const point = getCanvasPoint(e);
      setStartPoint(point);
      setIsDrawing(true);

      if (activeTool === "selection") {
        const element = getElementAtPosition(elements, point.x, point.y);
        if (!element) {
          if (!e.shiftKey) setSelectedIds(new Set());
          return;
        }
        if (e.shiftKey) {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(element.id)) next.delete(element.id);
            else next.add(element.id);
            return next;
          });
        } else if (!selectedIds.has(element.id)) {
          setSelectedIds(new Set([element.id]));
        }
        setStyle(styleFromElement(element));
      } else if (activeTool === "eraser") {
        const element = getElementAtPosition(elements, point.x, point.y);
        if (element) {
          setElements((prev) => prev.filter((el) => el.id !== element.id));
        }
      } else {
        const toolType = activeTool === "diamond" ? "rectangle" : activeTool;
        const newElement = createElement(toolType as ElementType, point.x, point.y, {
          strokeColor: style.strokeColor,
          fillColor: style.backgroundColor,
          strokeWidth: style.strokeWidth,
          strokeStyle: style.strokeStyle,
          sloppiness: style.sloppiness,
          edgeStyle: style.edgeStyle,
          opacity: style.opacity / 100,
        });
        setCurrentElement(newElement);
      }
    },
    [activeTool, elements, getCanvasPoint, isLocked, selectedIds, spacePressed, style]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (isPanning) {
        setScrollX((prev) => prev + e.movementX / zoom);
        setScrollY((prev) => prev + e.movementY / zoom);
        return;
      }
      if (!isDrawing || !startPoint) return;
      const point = getCanvasPoint(e);

      if (activeTool === "selection" && selectedIds.size > 0) {
        const dx = point.x - startPoint.x;
        const dy = point.y - startPoint.y;
        setElements((prev) =>
          prev.map((el) => (selectedIds.has(el.id) ? updateElement(el, { x: el.x + dx, y: el.y + dy }) : el))
        );
        setStartPoint(point);
      } else if (activeTool === "eraser") {
        const element = getElementAtPosition(elements, point.x, point.y);
        if (element) {
          setElements((prev) => prev.filter((el) => el.id !== element.id));
        }
      } else if (currentElement) {
        const width = point.x - currentElement.x;
        const height = point.y - currentElement.y;

        if (currentElement.type === "freedraw") {
          const newPoints = [
            ...currentElement.points,
            { x: point.x - currentElement.x, y: point.y - currentElement.y },
          ];
          setCurrentElement(updateElement(currentElement, { points: newPoints }));
        } else if (currentElement.type === "line" || currentElement.type === "arrow") {
          setCurrentElement(
            updateElement(currentElement, {
              points: [{ x: 0, y: 0 }, { x: width, y: height }],
              width: Math.abs(width),
              height: Math.abs(height),
            })
          );
        } else {
          setCurrentElement(updateElement(currentElement, { width, height }));
        }
      }
    },
    [isPanning, isDrawing, startPoint, activeTool, selectedIds, currentElement, elements, getCanvasPoint, zoom]
  );

  const handleMouseUp = useCallback(() => {
    if (currentElement) {
      const finished = normalizeElement(currentElement);
      setElements((prev) => [...prev, finished]);
      setSelectedIds(new Set([finished.id]));
    }
    setIsDrawing(false);
    setIsPanning(false);
    setCurrentElement(null);
    setStartPoint(null);
  }, [currentElement]);

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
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
    },
    [zoom, zoomAround]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;

      if (e.key === " ") {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.size > 0) {
        setElements((prev) => prev.filter((el) => !selectedIds.has(el.id)));
        setSelectedIds(new Set());
        return;
      }

      if (e.key === "Escape") {
        setSelectedIds(new Set());
        setMenuOpen(false);
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === "\\") {
        e.preventDefault();
        setSidebarOpen((open) => !open);
        return;
      }
      if (mod && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        handleZoomAction("in");
        return;
      }
      if (mod && e.key === "-") {
        e.preventDefault();
        handleZoomAction("out");
        return;
      }
      if (mod && e.key === "0") {
        e.preventDefault();
        handleZoomAction("reset");
        return;
      }
      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelectedIds(new Set(elements.map((el) => el.id)));
        return;
      }
      if (e.shiftKey && e.code === "Digit1") {
        e.preventDefault();
        handleZoomAction("fit");
        return;
      }
      if (mod || e.altKey) return;

      const key = e.key.toLowerCase();
      const tool = TOOLS.find((t) => t.shortcut.toLowerCase() === key);
      if (tool) {
        setActiveTool(tool.type);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === " ") setSpacePressed(false);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [selectedIds, elements, handleZoomAction]);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (menuOpen && !target.closest(".main-menu-container")) {
        setMenuOpen(false);
      }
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
    setSelectedIds(new Set());
    setMenuOpen(false);
  };

  const openCollaboration = () => router.push("/tools/collaborate-share");

  const exportImages = useCallback(
    (settings: ExportSetting[], targets: CanvasElement[], name: string) => {
      if (targets.length === 0) {
        toast("Nothing to export yet", { description: "Draw something on the canvas first." });
        return;
      }
      void exportElementsAsImages(targets, settings, name, canvasBgColor);
    },
    [canvasBgColor]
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

  const handleFlip = useCallback(
    (axis: "h" | "v") => {
      const around = getCommonBounds(selectedElements);
      updateSelected((el) => flipElement(el, axis, around));
    },
    [selectedElements, updateSelected]
  );

  const showShapePanel = selectedElements.length > 0 || DRAWING_TOOLS.has(activeTool);
  const canvasTool = spacePressed || isPanning ? "hand" : activeTool;

  return (
    <div className="editor-root" data-theme={theme}>
      <div
        ref={containerRef}
        className="excalidraw-container"
        data-tool={canvasTool}
        data-room-id={roomId}
      >
        <canvas
          ref={canvasRef}
          className="excalidraw-canvas"
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onWheel={handleWheel}
        />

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
                  exportImages([{ id: 0, scale: 2, format: "png" }], elements, "canvas");
                  setMenuOpen(false);
                }}
              >
                <PiImage size={16} />
                <span>Export image...</span>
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
              <button className="menu-item" onClick={() => toast("Shortcuts", { description: "V select · H hand · R rectangle · P pen · T text · Space+drag pan · Ctrl+\\ sidebar · Shift+1 fit" })}>
                <PiQuestion size={16} />
                <span>Help</span>
                <span className="menu-item__shortcut">?</span>
              </button>

              <div className="menu-separator" />

              <div className="menu-section">
                <label className="menu-section__label">Canvas background</label>
                <div className="menu-color-picker">
                  {CANVAS_BG_COLORS.map((color) => (
                    <button
                      key={color}
                      className={`color-swatch color-swatch--canvas ${canvasBgColor === color ? "color-swatch--selected" : ""}`}
                      style={{ backgroundColor: color }}
                      onClick={() => setCanvasBgColor(color)}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {showShapePanel && <ShapePropertiesPanel style={style} onChange={handleStyleChange} />}

        <div className="App-toolbar-container">
          <div className="Island">
            <div className="App-toolbar">
              <button
                className={`ToolIcon ${isLocked ? "ToolIcon--selected" : ""}`}
                onClick={() => setIsLocked(!isLocked)}
                title={isLocked ? "Unlock" : "Lock"}
              >
                <div className="ToolIcon__icon">
                  {isLocked ? <LockIcon size={22} /> : <UnlockIcon size={22} />}
                </div>
              </button>

              <div className="App-toolbar__divider" />

              {TOOLS.map((tool) => (
                <button
                  key={tool.type}
                  className={`ToolIcon ${activeTool === tool.type ? "ToolIcon--selected" : ""} ${tool.fillable ? "fillable" : ""}`}
                  onClick={() => setActiveTool(tool.type)}
                  title={`${tool.type} (${tool.shortcut})`}
                >
                  <div className="ToolIcon__icon">
                    <tool.icon size={22} />
                  </div>
                  <span className="ToolIcon__keybinding">{tool.shortcut}</span>
                </button>
              ))}
            </div>
          </div>
          <p className="App-toolbar__hint">
            To move canvas, hold <kbd>Scroll wheel</kbd> or <kbd>Space</kbd> while dragging, or use the hand tool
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
          <button title="Help">?</button>
        </div>
      </div>

      {sidebarOpen && (
        <DesignSidebar
          zoom={zoom}
          onZoom={handleZoomAction}
          onShare={openCollaboration}
          selection={selectionInfo}
          onPosition={handlePosition}
          onResize={(size) => updateSelected((el) => resizeElement(el, size))}
          onRotate={(degrees) => updateSelected((el) => ({ ...el, angle: ((degrees % 360) * Math.PI) / 180 }))}
          onFlip={handleFlip}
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
          canvasBgColor={canvasBgColor}
          onCanvasBgChange={setCanvasBgColor}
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
