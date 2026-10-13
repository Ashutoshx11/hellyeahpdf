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
  LibraryIcon,
  LockIcon,
  UnlockIcon,
  ZoomInIcon,
  ZoomOutIcon,
  MenuIcon,
  TrashIcon,
  ExportIcon,
  HelpIcon,
} from "./icons";
import type { BaseElement, CanvasElement, ElementType, Point } from "./types";
import { createElement, getElementAtPosition, updateElement } from "./elements";
import { renderElement } from "./renderer";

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

type StrokeStyle = "solid" | "dashed" | "dotted";
type Sloppiness = "architect" | "artist" | "cartoonist";
type EdgeStyle = "sharp" | "round";

type ElementStyleUpdates = Partial<
  Pick<
    BaseElement,
    | "strokeColor"
    | "fillColor"
    | "strokeWidth"
    | "strokeStyle"
    | "sloppiness"
    | "opacity"
  >
> & { edgeStyle?: EdgeStyle };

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

// Excalidraw color palette
const STROKE_COLORS = [
  "#ffffff", // white
  "#ff8787", // light red
  "#51cf66", // green
  "#339af0", // blue  
  "#fcc419", // yellow
  "#1e1e1e", // black
];

const BACKGROUND_COLORS = [
  "transparent",
  "#2b4a3f", // dark green
  "#3d5a4f", // medium green
  "#4a5a40", // olive
  "#3a4a5a", // dark blue
  "#4a4a3a", // dark yellow/brown
];

const CANVAS_BG_COLORS = [
  "#121212", // dark
  "#1e1e1e",
  "#2d2d2d",
  "#3d3d3d",
  "#ffffff", // light
];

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
  
  // Shape properties
  const [strokeColor, setStrokeColor] = useState("#ffffff");
  const [backgroundColor, setBackgroundColor] = useState("transparent");
  const [strokeWidth, setStrokeWidth] = useState<1 | 2 | 4>(2);
  const [strokeStyle, setStrokeStyle] = useState<StrokeStyle>("solid");
  const [sloppiness, setSloppiness] = useState<Sloppiness>("artist");
  const [edgeStyle, setEdgeStyle] = useState<EdgeStyle>("round");
  const [opacity, setOpacity] = useState(100);
  
  // Canvas background
  const [canvasBgColor, setCanvasBgColor] = useState("#121212");
  
  // Menu state
  const [menuOpen, setMenuOpen] = useState(false);
  const [customStrokeColor, setCustomStrokeColor] = useState("#ffffff");
  const [customBgColor, setCustomBgColor] = useState("#2b4a3f");
  
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentElement, setCurrentElement] = useState<CanvasElement | null>(null);
  const [startPoint, setStartPoint] = useState<Point | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 600 });

  // Update selected element properties
  const updateSelectedElement = useCallback((updates: ElementStyleUpdates) => {
    if (selectedIds.size === 0) return;
    const { edgeStyle: nextEdgeStyle, ...sharedUpdates } = updates;

    setElements((prev) => prev.map((element) => {
      if (!selectedIds.has(element.id)) return element;

      const updatedElement = { ...element, ...sharedUpdates };
      if (updatedElement.type === "rectangle" && nextEdgeStyle !== undefined) {
        return { ...updatedElement, edgeStyle: nextEdgeStyle };
      }

      return updatedElement;
    }));
  }, [selectedIds]);

  // Resize observer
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

  // Get mouse position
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

  // Render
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

    // Background
    ctx.fillStyle = canvasBgColor;
    ctx.fillRect(0, 0, canvasSize.width, canvasSize.height);

    ctx.save();
    ctx.scale(zoom, zoom);
    ctx.translate(scrollX, scrollY);

    // Elements
    elements.forEach((el) => {
      renderElement(ctx, el, selectedIds.has(el.id));
    });

    // Current element
    if (currentElement) {
      renderElement(ctx, currentElement, false);
    }

    ctx.restore();
  }, [elements, currentElement, selectedIds, canvasSize, zoom, scrollX, scrollY, canvasBgColor]);

  // Mouse handlers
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
        if (element) {
          setSelectedIds(new Set([element.id]));
        } else {
          setSelectedIds(new Set());
        }
      } else if (activeTool === "eraser") {
        const element = getElementAtPosition(elements, point.x, point.y);
        if (element) {
          setElements((prev) => prev.filter((el) => el.id !== element.id));
        }
      } else {
        const toolType = activeTool === "diamond" ? "rectangle" : activeTool;
        const newElement = createElement(toolType as ElementType, point.x, point.y, {
          strokeColor,
          fillColor: backgroundColor,
          strokeWidth,
          strokeStyle,
          sloppiness,
          edgeStyle,
          opacity: opacity / 100,
        });
        setCurrentElement(newElement);
      }
    },
    [activeTool, elements, getCanvasPoint, isLocked, strokeColor, backgroundColor, strokeWidth, strokeStyle, sloppiness, edgeStyle, opacity]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!isDrawing || !startPoint) return;
      const point = getCanvasPoint(e);

      if (activeTool === "hand") {
        const dx = (e.movementX) / zoom;
        const dy = (e.movementY) / zoom;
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

  // Wheel zoom/pan
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const delta = -e.deltaY * 0.001;
      setZoom((prev) => Math.min(Math.max(prev + delta, 0.1), 5));
    } else {
      setScrollX((prev) => prev - e.deltaX / zoom);
      setScrollY((prev) => prev - e.deltaY / zoom);
    }
  }, [zoom]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.size > 0) {
        setElements((prev) => prev.filter((el) => !selectedIds.has(el.id)));
        setSelectedIds(new Set());
        return;
      }

      const key = e.key.toLowerCase();
      const tool = TOOLS.find((t) => t.shortcut.toLowerCase() === key);
      if (tool) {
        setActiveTool(tool.type);
      }

      if ((e.ctrlKey || e.metaKey) && e.key === "=") {
        e.preventDefault();
        setZoom((prev) => Math.min(prev + 0.1, 5));
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "-") {
        e.preventDefault();
        setZoom((prev) => Math.max(prev - 0.1, 0.1));
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "0") {
        e.preventDefault();
        setZoom(1);
        setScrollX(0);
        setScrollY(0);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedIds]);

  // Close menu on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (menuOpen && !target.closest('.main-menu-container')) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, [menuOpen]);

  // Reset canvas
  const resetCanvas = () => {
    setElements([]);
    setSelectedIds(new Set());
    setMenuOpen(false);
  };

  // Check if current tool or selection supports properties
  const showPropertiesPanel = activeTool !== "hand" && activeTool !== "eraser";

  return (
    <div 
      ref={containerRef}
      className="excalidraw-container"
      data-tool={activeTool}
      data-room-id={roomId}
      data-theme={theme}
    >
      {/* Canvas */}
      <canvas
        ref={canvasRef}
        className="excalidraw-canvas"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
      />

      {/* Main Menu (Hamburger) */}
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
            <button className="menu-item">
              <span className="menu-item__icon">📂</span>
              <span>Open .excalidraw file</span>
            </button>
            <button className="menu-item">
              <span className="menu-item__icon">💾</span>
              <span>Save as .excalidraw</span>
            </button>
            
            <div className="menu-separator" />
            
            <button className="menu-item">
              <span className="menu-item__icon">📚</span>
              <span>Import library (.excalidrawlib)</span>
            </button>
            
            <div className="menu-separator" />
            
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

      {/* Left Panel - Shape Properties */}
      {showPropertiesPanel && (
        <div className="properties-panel">
          <div className="Island properties-panel__content">
            {/* Stroke Color */}
            <div className="property-group">
              <label className="property-label">Stroke</label>
              <div className="color-picker-row">
                {STROKE_COLORS.map((color) => (
                  <button
                    key={color}
                    className={`color-swatch ${strokeColor === color ? "color-swatch--selected" : ""}`}
                    style={{ backgroundColor: color }}
                    onClick={() => {
                      setStrokeColor(color);
                      updateSelectedElement({ strokeColor: color });
                    }}
                  />
                ))}
                {/* Custom color picker */}
                <div className="color-swatch color-swatch--custom">
                  <input
                    type="color"
                    value={customStrokeColor}
                    onChange={(e) => {
                      setCustomStrokeColor(e.target.value);
                      setStrokeColor(e.target.value);
                      updateSelectedElement({ strokeColor: e.target.value });
                    }}
                    className="color-input-hidden"
                  />
                </div>
              </div>
            </div>

            {/* Background Color */}
            <div className="property-group">
              <label className="property-label">Background</label>
              <div className="color-picker-row">
                <button
                  className={`color-swatch color-swatch--transparent ${backgroundColor === "transparent" ? "color-swatch--selected" : ""}`}
                  onClick={() => {
                    setBackgroundColor("transparent");
                    updateSelectedElement({ fillColor: "transparent" });
                  }}
                />
                {BACKGROUND_COLORS.slice(1).map((color) => (
                  <button
                    key={color}
                    className={`color-swatch ${backgroundColor === color ? "color-swatch--selected" : ""}`}
                    style={{ backgroundColor: color }}
                    onClick={() => {
                      setBackgroundColor(color);
                      updateSelectedElement({ fillColor: color });
                    }}
                  />
                ))}
                {/* Custom color picker */}
                <div className="color-swatch color-swatch--custom">
                  <input
                    type="color"
                    value={customBgColor}
                    onChange={(e) => {
                      setCustomBgColor(e.target.value);
                      setBackgroundColor(e.target.value);
                      updateSelectedElement({ fillColor: e.target.value });
                    }}
                    className="color-input-hidden"
                  />
                </div>
              </div>
            </div>

            {/* Stroke Width */}
            <div className="property-group">
              <label className="property-label">Stroke width</label>
              <div className="button-group">
                {([1, 2, 4] as const).map((width) => (
                  <button
                    key={width}
                    className={`property-btn ${strokeWidth === width ? "property-btn--selected" : ""}`}
                    onClick={() => {
                      setStrokeWidth(width);
                      updateSelectedElement({ strokeWidth: width });
                    }}
                    title={width === 1 ? "Thin" : width === 2 ? "Medium" : "Bold"}
                  >
                    <svg width="24" height="24" viewBox="0 0 24 24">
                      <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" strokeWidth={width} strokeLinecap="round" />
                    </svg>
                  </button>
                ))}
              </div>
            </div>

            {/* Stroke Style */}
            <div className="property-group">
              <label className="property-label">Stroke style</label>
              <div className="button-group">
                <button
                  className={`property-btn ${strokeStyle === "solid" ? "property-btn--selected" : ""}`}
                  onClick={() => {
                    setStrokeStyle("solid");
                    updateSelectedElement({ strokeStyle: "solid" });
                  }}
                  title="Solid"
                >
                  <svg width="24" height="24" viewBox="0 0 24 24">
                    <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </button>
                <button
                  className={`property-btn ${strokeStyle === "dashed" ? "property-btn--selected" : ""}`}
                  onClick={() => {
                    setStrokeStyle("dashed");
                    updateSelectedElement({ strokeStyle: "dashed" });
                  }}
                  title="Dashed"
                >
                  <svg width="24" height="24" viewBox="0 0 24 24">
                    <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" strokeWidth="2" strokeDasharray="6 3" strokeLinecap="round" />
                  </svg>
                </button>
                <button
                  className={`property-btn ${strokeStyle === "dotted" ? "property-btn--selected" : ""}`}
                  onClick={() => {
                    setStrokeStyle("dotted");
                    updateSelectedElement({ strokeStyle: "dotted" });
                  }}
                  title="Dotted"
                >
                  <svg width="24" height="24" viewBox="0 0 24 24">
                    <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" strokeWidth="2" strokeDasharray="2 3" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Sloppiness */}
            <div className="property-group">
              <label className="property-label">Sloppiness</label>
              <div className="button-group">
                <button
                  className={`property-btn ${sloppiness === "architect" ? "property-btn--selected" : ""}`}
                  onClick={() => {
                    setSloppiness("architect");
                    updateSelectedElement({ sloppiness: "architect" });
                  }}
                  title="Architect"
                >
                  <svg width="24" height="24" viewBox="0 0 24 24">
                    <path d="M4 16 C8 14, 12 14, 20 16" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
                  </svg>
                </button>
                <button
                  className={`property-btn ${sloppiness === "artist" ? "property-btn--selected" : ""}`}
                  onClick={() => {
                    setSloppiness("artist");
                    updateSelectedElement({ sloppiness: "artist" });
                  }}
                  title="Artist"
                >
                  <svg width="24" height="24" viewBox="0 0 24 24">
                    <path d="M4 16 C6 13, 10 17, 14 14 C18 11, 18 15, 20 14" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
                  </svg>
                </button>
                <button
                  className={`property-btn ${sloppiness === "cartoonist" ? "property-btn--selected" : ""}`}
                  onClick={() => {
                    setSloppiness("cartoonist");
                    updateSelectedElement({ sloppiness: "cartoonist" });
                  }}
                  title="Cartoonist"
                >
                  <svg width="24" height="24" viewBox="0 0 24 24">
                    <path d="M4 16 C5 10, 8 20, 12 12 C16 4, 17 18, 20 14" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Edges */}
            <div className="property-group">
              <label className="property-label">Edges</label>
              <div className="button-group">
                <button
                  className={`property-btn ${edgeStyle === "sharp" ? "property-btn--selected" : ""}`}
                  onClick={() => {
                    setEdgeStyle("sharp");
                    updateSelectedElement({ edgeStyle: "sharp" });
                  }}
                  title="Sharp"
                >
                  <svg width="24" height="24" viewBox="0 0 24 24">
                    <rect x="5" y="5" width="14" height="14" stroke="currentColor" strokeWidth="1.5" fill="none" />
                  </svg>
                </button>
                <button
                  className={`property-btn ${edgeStyle === "round" ? "property-btn--selected" : ""}`}
                  onClick={() => {
                    setEdgeStyle("round");
                    updateSelectedElement({ edgeStyle: "round" });
                  }}
                  title="Round"
                >
                  <svg width="24" height="24" viewBox="0 0 24 24">
                    <rect x="5" y="5" width="14" height="14" rx="3" stroke="currentColor" strokeWidth="1.5" fill="none" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Opacity */}
            <div className="property-group">
              <label className="property-label">Opacity</label>
              <div className="opacity-container">
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={opacity}
                  onChange={(e) => {
                    const val = parseInt(e.target.value);
                    setOpacity(val);
                    updateSelectedElement({ opacity: val / 100 });
                  }}
                  className="opacity-slider"
                />
                <div className="opacity-labels">
                  <span>0</span>
                  <span>100</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Top toolbar */}
      <div className="App-toolbar-container">
        <div className="Island">
          <div className="App-toolbar">
            {/* Lock button */}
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

            {/* Tool buttons */}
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
      </div>

      {/* Top right - Library button */}
      <div className="layer-ui__wrapper__top-right">
        <button className="default-sidebar-trigger" title="Library">
          <LibraryIcon size={20} />
        </button>
      </div>

      {/* Bottom left - Zoom controls */}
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

      {/* Bottom right - Help */}
      <div className="help-icon">
        <button title="Help">?</button>
      </div>
    </div>
  );
}
