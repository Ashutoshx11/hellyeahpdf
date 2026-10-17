"use client";

import React, { useRef, useEffect, useState, useCallback } from "react";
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
  TrashIcon,
  ExportIcon,
  HelpIcon,
  SidebarIcon,
} from "./icons";
import type { CanvasElement, ElementType, Point } from "./types";
import { createElement, getElementAtPosition, updateElement } from "./elements";
import { renderElement } from "./renderer";
import DesignSidebar, { CANVAS_BG_COLORS, type ShapeStyle } from "./DesignSidebar";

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

export default function Whiteboard({ roomId, theme = "dark" }: WhiteboardProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [elements, setElements] = useState<CanvasElement[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeTool, setActiveTool] = useState<Tool>("selection");
  const [isLocked, setIsLocked] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [scrollX, setScrollX] = useState(0);
  const [scrollY, setScrollY] = useState(0);

  const [style, setStyle] = useState<ShapeStyle>(DEFAULT_STYLE);
  const [canvasBgColor, setCanvasBgColor] = useState(CANVAS_BG_COLORS[0]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);

  const [isDrawing, setIsDrawing] = useState(false);
  const [currentElement, setCurrentElement] = useState<CanvasElement | null>(null);
  const [startPoint, setStartPoint] = useState<Point | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 600 });

  const handleStyleChange = useCallback(
    (updates: Partial<ShapeStyle>) => {
      setStyle((prev) => ({ ...prev, ...updates }));
      if (selectedIds.size === 0) return;

      const { backgroundColor, opacity, edgeStyle, ...rest } = updates;
      const shared: Partial<CanvasElement> = { ...rest };
      if (backgroundColor !== undefined) shared.fillColor = backgroundColor;
      if (opacity !== undefined) shared.opacity = opacity / 100;

      setElements((prev) =>
        prev.map((element) => {
          if (!selectedIds.has(element.id)) return element;
          const updated = { ...element, ...shared } as CanvasElement;
          if (updated.type === "rectangle" && edgeStyle !== undefined) {
            return { ...updated, edgeStyle };
          }
          return updated;
        })
      );
    },
    [selectedIds]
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
      if (isLocked) return;
      const point = getCanvasPoint(e);
      setStartPoint(point);
      setIsDrawing(true);

      if (activeTool === "hand") {
        return;
      }

      if (activeTool === "selection") {
        const element = getElementAtPosition(elements, point.x, point.y);
        setSelectedIds(element ? new Set([element.id]) : new Set());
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
    [activeTool, elements, getCanvasPoint, isLocked, style]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!isDrawing || !startPoint) return;
      const point = getCanvasPoint(e);

      if (activeTool === "hand") {
        const dx = e.movementX / zoom;
        const dy = e.movementY / zoom;
        setScrollX((prev) => prev + dx);
        setScrollY((prev) => prev + dy);
        return;
      }

      if (activeTool === "selection" && selectedIds.size > 0) {
        const dx = point.x - startPoint.x;
        const dy = point.y - startPoint.y;
        setElements((prev) =>
          prev.map((el) =>
            selectedIds.has(el.id) ? updateElement(el, { x: el.x + dx, y: el.y + dy }) : el
          )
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
    [isDrawing, startPoint, activeTool, selectedIds, currentElement, elements, getCanvasPoint, zoom]
  );

  const handleMouseUp = useCallback(() => {
    if (currentElement) {
      setElements((prev) => [...prev, currentElement]);
    }
    setIsDrawing(false);
    setCurrentElement(null);
    setStartPoint(null);
  }, [currentElement]);

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        const delta = -e.deltaY * 0.001;
        setZoom((prev) => Math.min(Math.max(prev + delta, 0.1), 5));
      } else {
        setScrollX((prev) => prev - e.deltaX / zoom);
        setScrollY((prev) => prev - e.deltaY / zoom);
      }
    },
    [zoom]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.size > 0) {
        setElements((prev) => prev.filter((el) => !selectedIds.has(el.id)));
        setSelectedIds(new Set());
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        setSidebarOpen((open) => !open);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === "=") {
        e.preventDefault();
        setZoom((prev) => Math.min(prev + 0.1, 5));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "-") {
        e.preventDefault();
        setZoom((prev) => Math.max(prev - 0.1, 0.1));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "0") {
        e.preventDefault();
        setZoom(1);
        setScrollX(0);
        setScrollY(0);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const key = e.key.toLowerCase();
      const tool = TOOLS.find((t) => t.shortcut.toLowerCase() === key);
      if (tool) {
        setActiveTool(tool.type);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedIds]);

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

  const selectedElements = elements.filter((el) => selectedIds.has(el.id));
  const showShapeSections = selectedElements.length > 0 || DRAWING_TOOLS.has(activeTool);
  const selectionLabel =
    selectedElements.length > 1
      ? `${selectedElements.length} elements`
      : selectedElements.length === 1
        ? ELEMENT_LABELS[selectedElements[0].type]
        : null;

  return (
    <div className="editor-root" data-theme={theme}>
      <div
        ref={containerRef}
        className="excalidraw-container"
        data-tool={activeTool}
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
              <button className="menu-item" onClick={resetCanvas}>
                <TrashIcon size={16} />
                <span>Reset the canvas</span>
              </button>
              <button className="menu-item">
                <ExportIcon size={16} />
                <span>Export image...</span>
                <span className="menu-item__shortcut">Ctrl+Shift+E</span>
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

              <div className="menu-separator" />

              <button className="menu-item">
                <HelpIcon size={16} />
                <span>Help</span>
                <span className="menu-item__shortcut">?</span>
              </button>
            </div>
          )}
        </div>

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
            To move canvas, hold Scroll wheel or Space while dragging, or use the hand tool
          </p>
        </div>

        <div className="layer-ui__wrapper__top-right">
          <button
            className={`default-sidebar-trigger ${sidebarOpen ? "default-sidebar-trigger--active" : ""}`}
            onClick={() => setSidebarOpen((open) => !open)}
            title={sidebarOpen ? "Hide sidebar (Ctrl+\\)" : "Show sidebar (Ctrl+\\)"}
            aria-pressed={sidebarOpen}
          >
            <SidebarIcon size={20} />
          </button>
        </div>

        <div className="App-bottom-bar">
          <div className="Island">
            <div className="zoom-actions">
              <button
                className="zoom-button"
                onClick={() => setZoom((prev) => Math.max(prev - 0.1, 0.1))}
                title="Zoom out"
              >
                <ZoomOutIcon size={18} />
              </button>
              <button
                className="zoom-button zoom-value"
                onClick={() => {
                  setZoom(1);
                  setScrollX(0);
                  setScrollY(0);
                }}
                title="Reset zoom"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                className="zoom-button"
                onClick={() => setZoom((prev) => Math.min(prev + 0.1, 5))}
                title="Zoom in"
              >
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
          showShapeSections={showShapeSections}
          selectionLabel={selectionLabel}
          style={style}
          onStyleChange={handleStyleChange}
          canvasBgColor={canvasBgColor}
          onCanvasBgChange={setCanvasBgColor}
        />
      )}
    </div>
  );
}
