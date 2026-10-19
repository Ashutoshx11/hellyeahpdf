"use client";

import { useRef, useEffect, useState, useCallback } from "react";
import { nanoid } from "nanoid";
import type { CanvasElement, ElementType, Point, CanvasState } from "./types";
import { createElement, getElementAtPosition, updateElement } from "./elements";
import { renderElement, renderGrid } from "./renderer";

interface CanvasProps {
  width?: number;
  height?: number;
  showGrid?: boolean;
  theme?: "light" | "dark";
  onElementsChange?: (elements: CanvasElement[]) => void;
}

const INITIAL_STATE: CanvasState = {
  elements: [],
  selectedElementIds: new Set(),
  activeTool: "selection",
  zoom: 1,
  scrollX: 0,
  scrollY: 0,
  strokeColor: "#1e1e1e",
  fillColor: "transparent",
  strokeWidth: 2,
};

export default function Canvas({
  width,
  height,
  showGrid = true,
  theme = "dark",
  onElementsChange,
}: CanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  
  const [state, setState] = useState<CanvasState>(INITIAL_STATE);
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentElement, setCurrentElement] = useState<CanvasElement | null>(null);
  const [startPoint, setStartPoint] = useState<Point | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 600 });

  // Resize observer for responsive canvas
  useEffect(() => {
    if (!containerRef.current) return;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width: w, height: h } = entry.contentRect;
        setCanvasSize({ width: w, height: h });
      }
    });

    resizeObserver.observe(containerRef.current);
    return () => resizeObserver.disconnect();
  }, []);

  // Get mouse position relative to canvas with zoom and scroll
  const getCanvasPoint = useCallback(
    (e: React.MouseEvent): Point => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };

      const rect = canvas.getBoundingClientRect();
      const x = (e.clientX - rect.left) / state.zoom - state.scrollX;
      const y = (e.clientY - rect.top) / state.zoom - state.scrollY;
      return { x, y };
    },
    [state.zoom, state.scrollX, state.scrollY]
  );

  // Render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Set canvas size with device pixel ratio for sharp rendering
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvasSize.width * dpr;
    canvas.height = canvasSize.height * dpr;
    canvas.style.width = `${canvasSize.width}px`;
    canvas.style.height = `${canvasSize.height}px`;
    ctx.scale(dpr, dpr);

    // Clear canvas
    ctx.fillStyle = theme === "dark" ? "#1a1a2e" : "#ffffff";
    ctx.fillRect(0, 0, canvasSize.width, canvasSize.height);

    // Apply zoom and scroll
    ctx.save();
    ctx.scale(state.zoom, state.zoom);
    ctx.translate(state.scrollX, state.scrollY);

    // Draw grid
    if (showGrid) {
      renderGrid(
        ctx,
        canvasSize.width / state.zoom,
        canvasSize.height / state.zoom,
        -state.scrollX,
        -state.scrollY,
        1,
        20
      );
    }

    // Draw all elements
    state.elements.forEach((element) => {
      const isSelected = state.selectedElementIds.has(element.id);
      renderElement(ctx, element, isSelected);
    });

    // Draw current element being created
    if (currentElement) {
      renderElement(ctx, currentElement, false);
    }

    ctx.restore();
  }, [state, currentElement, canvasSize, showGrid, theme]);

  // Mouse event handlers
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      const point = getCanvasPoint(e);
      setStartPoint(point);
      setIsDrawing(true);

      if (state.activeTool === "selection") {
        // Try to select an element
        const element = getElementAtPosition(state.elements, point.x, point.y);
        if (element) {
          setState((prev) => ({
            ...prev,
            selectedElementIds: new Set([element.id]),
          }));
        } else {
          setState((prev) => ({
            ...prev,
            selectedElementIds: new Set(),
          }));
        }
      } else {
        // Start creating a new element
        const newElement = createElement(state.activeTool, point.x, point.y, {
          strokeColor: state.strokeColor,
          fillColor: state.fillColor,
          strokeWidth: state.strokeWidth,
        });
        setCurrentElement(newElement);
      }
    },
    [getCanvasPoint, state.activeTool, state.elements, state.strokeColor, state.fillColor, state.strokeWidth]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!isDrawing || !startPoint) return;

      const point = getCanvasPoint(e);

      if (state.activeTool === "selection") {
        // Move selected elements
        if (state.selectedElementIds.size > 0) {
          const dx = point.x - startPoint.x;
          const dy = point.y - startPoint.y;

          setState((prev) => ({
            ...prev,
            elements: prev.elements.map((el) =>
              prev.selectedElementIds.has(el.id)
                ? updateElement(el, { x: el.x + dx, y: el.y + dy })
                : el
            ),
          }));
          setStartPoint(point);
        }
      } else if (currentElement) {
        // Update the element being drawn
        const width = point.x - currentElement.x;
        const height = point.y - currentElement.y;

        if (currentElement.type === "freedraw") {
          const newPoints = [
            ...(currentElement as any).points,
            { x: point.x - currentElement.x, y: point.y - currentElement.y },
          ];
          setCurrentElement(
            updateElement(currentElement, { points: newPoints } as any)
          );
        } else if (currentElement.type === "line" || currentElement.type === "arrow") {
          setCurrentElement(
            updateElement(currentElement, {
              points: [{ x: 0, y: 0 }, { x: width, y: height }],
              width: Math.abs(width),
              height: Math.abs(height),
            } as any)
          );
        } else {
          // Rectangle, ellipse
          setCurrentElement(
            updateElement(currentElement, {
              width,
              height,
            })
          );
        }
      }
    },
    [isDrawing, startPoint, getCanvasPoint, state.activeTool, state.selectedElementIds, currentElement]
  );

  const handleMouseUp = useCallback(() => {
    if (currentElement) {
      // Add the element to the state
      setState((prev) => ({
        ...prev,
        elements: [...prev.elements, currentElement],
      }));
      onElementsChange?.([...state.elements, currentElement]);
    }

    setIsDrawing(false);
    setCurrentElement(null);
    setStartPoint(null);
  }, [currentElement, state.elements, onElementsChange]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Delete selected elements
      if ((e.key === "Delete" || e.key === "Backspace") && state.selectedElementIds.size > 0) {
        setState((prev) => ({
          ...prev,
          elements: prev.elements.filter((el) => !prev.selectedElementIds.has(el.id)),
          selectedElementIds: new Set(),
        }));
      }

      // Tool shortcuts
      switch (e.key.toLowerCase()) {
        case "v":
        case "1":
          setState((prev) => ({ ...prev, activeTool: "selection" }));
          break;
        case "r":
        case "2":
          setState((prev) => ({ ...prev, activeTool: "rectangle" }));
          break;
        case "o":
        case "3":
          setState((prev) => ({ ...prev, activeTool: "ellipse" }));
          break;
        case "l":
        case "4":
          setState((prev) => ({ ...prev, activeTool: "line" }));
          break;
        case "a":
        case "5":
          setState((prev) => ({ ...prev, activeTool: "arrow" }));
          break;
        case "p":
        case "6":
          setState((prev) => ({ ...prev, activeTool: "freedraw" }));
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [state.selectedElementIds]);

  // Wheel zoom/pan
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    
    if (e.ctrlKey || e.metaKey) {
      // Zoom
      const delta = -e.deltaY * 0.001;
      setState((prev) => ({
        ...prev,
        zoom: Math.min(Math.max(prev.zoom + delta, 0.1), 5),
      }));
    } else {
      // Pan
      setState((prev) => ({
        ...prev,
        scrollX: prev.scrollX - e.deltaX / prev.zoom,
        scrollY: prev.scrollY - e.deltaY / prev.zoom,
      }));
    }
  }, []);

  return (
    <div 
      ref={containerRef} 
      className="relative w-full h-full overflow-hidden"
      style={{ width: width || "100%", height: height || "100%" }}
    >
      <canvas
        ref={canvasRef}
        className="cursor-crosshair touch-none"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
      />
      
      {/* Toolbar */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 flex gap-1 bg-background/90 backdrop-blur border border-border rounded-lg p-1 shadow-lg">
        <ToolButton
          active={state.activeTool === "selection"}
          onClick={() => setState((prev) => ({ ...prev, activeTool: "selection" }))}
          title="Selection (V)"
        >
          <SelectionIcon />
        </ToolButton>
        <ToolButton
          active={state.activeTool === "rectangle"}
          onClick={() => setState((prev) => ({ ...prev, activeTool: "rectangle" }))}
          title="Rectangle (R)"
        >
          <RectangleIcon />
        </ToolButton>
        <ToolButton
          active={state.activeTool === "ellipse"}
          onClick={() => setState((prev) => ({ ...prev, activeTool: "ellipse" }))}
          title="Ellipse (O)"
        >
          <EllipseIcon />
        </ToolButton>
        <ToolButton
          active={state.activeTool === "line"}
          onClick={() => setState((prev) => ({ ...prev, activeTool: "line" }))}
          title="Line (L)"
        >
          <LineIcon />
        </ToolButton>
        <ToolButton
          active={state.activeTool === "arrow"}
          onClick={() => setState((prev) => ({ ...prev, activeTool: "arrow" }))}
          title="Arrow (A)"
        >
          <ArrowIcon />
        </ToolButton>
        <ToolButton
          active={state.activeTool === "freedraw"}
          onClick={() => setState((prev) => ({ ...prev, activeTool: "freedraw" }))}
          title="Pencil (P)"
        >
          <PencilIcon />
        </ToolButton>
      </div>

      {/* Zoom indicator */}
      <div className="absolute bottom-4 right-4 bg-background/90 backdrop-blur border border-border rounded px-2 py-1 text-xs text-muted-foreground">
        {Math.round(state.zoom * 100)}%
      </div>
    </div>
  );
}

// Tool button component
function ToolButton({
  active,
  onClick,
  title,
  children,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      className={`p-2 rounded transition-colors ${
        active
          ? "bg-primary text-primary-foreground"
          : "hover:bg-muted text-foreground"
      }`}
      onClick={onClick}
      title={title}
    >
      {children}
    </button>
  );
}

// Icons
function SelectionIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z" />
    </svg>
  );
}

function RectangleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="3" width="18" height="18" rx="2" />
    </svg>
  );
}

function EllipseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <ellipse cx="12" cy="12" rx="9" ry="9" />
    </svg>
  );
}

function LineIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="5" y1="19" x2="19" y2="5" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="5" y1="19" x2="19" y2="5" />
      <polyline points="9 5 19 5 19 15" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
    </svg>
  );
}
