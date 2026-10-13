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
} from "./icons";
import type { CanvasElement, ElementType, Point } from "./types";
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

interface WhiteboardProps {
  roomId?: string;
  theme?: "light" | "dark";
}

const TOOLS: { type: Tool; icon: React.FC<any>; shortcut: string; fillable?: boolean }[] = [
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

const STROKE_COLORS = [
  "#1e1e1e", "#e03131", "#2f9e44", "#1971c2", "#f08c00", "#9c36b5"
];

const FILL_COLORS = [
  "transparent", "#ffc9c9", "#b2f2bb", "#a5d8ff", "#ffec99", "#eebefa"
];

const STROKE_WIDTHS = [1, 2, 4];
const CORNER_RADIUS = [0, 8, 16];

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
  
  const [strokeColor, setStrokeColor] = useState("#1e1e1e");
  const [fillColor, setFillColor] = useState("transparent");
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [cornerRadius, setCornerRadius] = useState(0);
  
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentElement, setCurrentElement] = useState<CanvasElement | null>(null);
  const [startPoint, setStartPoint] = useState<Point | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 600 });

  // Get selected element
  const selectedElement = elements.find((el) => selectedIds.has(el.id));

  // Update selected element properties
  const updateSelectedElement = useCallback((updates: Partial<CanvasElement>) => {
    if (selectedIds.size === 0) return;
    setElements((prev) =>
      prev.map((el) => (selectedIds.has(el.id) ? { ...el, ...updates } : el))
    );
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
    ctx.fillStyle = theme === "dark" ? "#121212" : "#ffffff";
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
  }, [elements, currentElement, selectedIds, canvasSize, zoom, scrollX, scrollY, theme]);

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
          fillColor,
          strokeWidth,
        });
        // Add corner radius for rectangles
        if (toolType === "rectangle") {
          (newElement as any).roundness = cornerRadius;
        }
        setCurrentElement(newElement);
      }
    },
    [activeTool, elements, getCanvasPoint, isLocked, strokeColor, fillColor, strokeWidth, cornerRadius]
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
            ...(currentElement as any).points,
            { x: point.x - currentElement.x, y: point.y - currentElement.y },
          ];
          setCurrentElement(updateElement(currentElement, { points: newPoints } as any));
        } else if (currentElement.type === "line" || currentElement.type === "arrow") {
          setCurrentElement(
            updateElement(currentElement, {
              points: [{ x: 0, y: 0 }, { x: width, y: height }],
              width: Math.abs(width),
              height: Math.abs(height),
            } as any)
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

  // Check if current tool or selection supports properties
  const showPropertiesPanel = activeTool !== "hand" && activeTool !== "eraser";

  return (
    <div 
      ref={containerRef}
      className="excalidraw-container"
      data-tool={activeTool}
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

      {/* Left Panel - Shape Properties */}
      {showPropertiesPanel && (
        <div className="properties-panel">
          <div className="Island properties-panel__content">
            {/* Stroke Color */}
            <div className="property-group">
              <label className="property-label">Stroke</label>
              <div className="color-picker">
                {STROKE_COLORS.map((color) => (
                  <button
                    key={color}
                    className={`color-swatch ${strokeColor === color ? "color-swatch--selected" : ""}`}
                    style={{ backgroundColor: color }}
                    onClick={() => {
                      setStrokeColor(color);
                      updateSelectedElement({ strokeColor: color });
                    }}
                    title={color}
                  />
                ))}
              </div>
            </div>

            {/* Fill Color */}
            <div className="property-group">
              <label className="property-label">Background</label>
              <div className="color-picker">
                {FILL_COLORS.map((color) => (
                  <button
                    key={color}
                    className={`color-swatch ${fillColor === color ? "color-swatch--selected" : ""} ${color === "transparent" ? "color-swatch--transparent" : ""}`}
                    style={{ backgroundColor: color === "transparent" ? "#fff" : color }}
                    onClick={() => {
                      setFillColor(color);
                      updateSelectedElement({ fillColor: color });
                    }}
                    title={color === "transparent" ? "None" : color}
                  />
                ))}
              </div>
            </div>

            {/* Stroke Width */}
            <div className="property-group">
              <label className="property-label">Stroke width</label>
              <div className="stroke-width-picker">
                {STROKE_WIDTHS.map((width) => (
                  <button
                    key={width}
                    className={`stroke-width-btn ${strokeWidth === width ? "stroke-width-btn--selected" : ""}`}
                    onClick={() => {
                      setStrokeWidth(width);
                      updateSelectedElement({ strokeWidth: width });
                    }}
                    title={`${width}px`}
                  >
                    <svg width="20" height="20" viewBox="0 0 20 20">
                      <line 
                        x1="4" y1="10" x2="16" y2="10" 
                        stroke="currentColor" 
                        strokeWidth={width} 
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                ))}
              </div>
            </div>

            {/* Corner Radius (for rectangles) */}
            {(activeTool === "rectangle" || (selectedElement?.type === "rectangle")) && (
              <div className="property-group">
                <label className="property-label">Corners</label>
                <div className="corner-radius-picker">
                  {CORNER_RADIUS.map((radius) => (
                    <button
                      key={radius}
                      className={`corner-radius-btn ${cornerRadius === radius ? "corner-radius-btn--selected" : ""}`}
                      onClick={() => {
                        setCornerRadius(radius);
                        updateSelectedElement({ roundness: radius } as any);
                      }}
                      title={radius === 0 ? "Sharp" : `${radius}px`}
                    >
                      <svg width="20" height="20" viewBox="0 0 20 20">
                        <rect 
                          x="3" y="3" width="14" height="14" 
                          rx={radius / 2} 
                          fill="none" 
                          stroke="currentColor" 
                          strokeWidth="1.5"
                        />
                      </svg>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Opacity */}
            <div className="property-group">
              <label className="property-label">Opacity</label>
              <input
                type="range"
                min="0"
                max="100"
                value={(selectedElement?.opacity ?? 1) * 100}
                onChange={(e) => {
                  const opacity = parseInt(e.target.value) / 100;
                  updateSelectedElement({ opacity });
                }}
                className="opacity-slider"
              />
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
