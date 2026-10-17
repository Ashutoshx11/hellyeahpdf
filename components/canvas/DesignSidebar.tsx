"use client";

import React from "react";
import type { EdgeStyle, Sloppiness, StrokeStyle } from "./types";

export interface ShapeStyle {
  strokeColor: string;
  backgroundColor: string;
  strokeWidth: 1 | 2 | 4;
  strokeStyle: StrokeStyle;
  sloppiness: Sloppiness;
  edgeStyle: EdgeStyle;
  opacity: number;
}

const STROKE_COLORS = ["#ffffff", "#ff8787", "#51cf66", "#339af0", "#fcc419", "#1e1e1e"];
const BACKGROUND_COLORS = ["transparent", "#2b4a3f", "#3d5a4f", "#4a5a40", "#3a4a5a", "#4a4a3a"];
export const CANVAS_BG_COLORS = ["#121212", "#1e1e1e", "#2d2d2d", "#3d3d3d", "#ffffff"];

interface DesignSidebarProps {
  zoom: number;
  showShapeSections: boolean;
  selectionLabel: string | null;
  style: ShapeStyle;
  onStyleChange: (updates: Partial<ShapeStyle>) => void;
  canvasBgColor: string;
  onCanvasBgChange: (color: string) => void;
}

function Section({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <section className="ds-section">
      <h3 className="ds-section__title">{title}</h3>
      {children}
    </section>
  );
}

function Swatches({
  colors,
  value,
  onChange,
}: {
  colors: string[];
  value: string;
  onChange: (color: string) => void;
}) {
  const isCustom = !colors.includes(value);
  return (
    <div className="ds-swatches">
      {colors.map((color) => (
        <button
          key={color}
          className={`ds-swatch ${color === "transparent" ? "ds-swatch--transparent" : ""} ${value === color ? "ds-swatch--selected" : ""}`}
          style={color === "transparent" ? undefined : { backgroundColor: color }}
          onClick={() => onChange(color)}
          title={color}
        />
      ))}
      <label className={`ds-swatch ds-swatch--custom ${isCustom ? "ds-swatch--selected" : ""}`} title="Custom color">
        <input
          type="color"
          value={isCustom && value.startsWith("#") ? value : "#ffffff"}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    </div>
  );
}

function Segmented<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: T; title: string; icon: React.ReactNode }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="ds-segmented">
      {options.map((option) => (
        <button
          key={String(option.value)}
          className={`ds-segmented__btn ${value === option.value ? "ds-segmented__btn--selected" : ""}`}
          onClick={() => onChange(option.value)}
          title={option.title}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round">
            {option.icon}
          </svg>
        </button>
      ))}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="ds-row">
      <span className="ds-row__label">{label}</span>
      {children}
    </div>
  );
}

export default function DesignSidebar({
  zoom,
  showShapeSections,
  selectionLabel,
  style,
  onStyleChange,
  canvasBgColor,
  onCanvasBgChange,
}: DesignSidebarProps) {
  return (
    <aside className="design-sidebar" onWheel={(e) => e.stopPropagation()}>
      <header className="ds-header">
        <div className="ds-tabs">
          <span className="ds-tab ds-tab--active">Design</span>
        </div>
        <span className="ds-zoom">{Math.round(zoom * 100)}%</span>
      </header>

      {selectionLabel && <div className="ds-selection-label">{selectionLabel}</div>}

      {showShapeSections ? (
        <>
          <Section title="Appearance">
            <Row label="Opacity">
              <div className="ds-slider">
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={style.opacity}
                  onChange={(e) => onStyleChange({ opacity: parseInt(e.target.value) })}
                />
                <span className="ds-slider__value">{style.opacity}%</span>
              </div>
            </Row>
            <Row label="Edges">
              <Segmented
                value={style.edgeStyle}
                onChange={(edgeStyle) => onStyleChange({ edgeStyle })}
                options={[
                  { value: "sharp", title: "Sharp", icon: <rect x="5" y="5" width="14" height="14" strokeWidth="1.5" /> },
                  { value: "round", title: "Round", icon: <rect x="5" y="5" width="14" height="14" rx="4" strokeWidth="1.5" /> },
                ]}
              />
            </Row>
            <Row label="Sloppiness">
              <Segmented
                value={style.sloppiness}
                onChange={(sloppiness) => onStyleChange({ sloppiness })}
                options={[
                  { value: "architect", title: "Architect", icon: <path d="M4 16 C8 14, 12 14, 20 16" strokeWidth="2" /> },
                  { value: "artist", title: "Artist", icon: <path d="M4 16 C6 13, 10 17, 14 14 C18 11, 18 15, 20 14" strokeWidth="2" /> },
                  { value: "cartoonist", title: "Cartoonist", icon: <path d="M4 16 C5 10, 8 20, 12 12 C16 4, 17 18, 20 14" strokeWidth="2" /> },
                ]}
              />
            </Row>
          </Section>

          <Section title="Fill">
            <Swatches
              colors={BACKGROUND_COLORS}
              value={style.backgroundColor}
              onChange={(backgroundColor) => onStyleChange({ backgroundColor })}
            />
          </Section>

          <Section title="Stroke">
            <Swatches
              colors={STROKE_COLORS}
              value={style.strokeColor}
              onChange={(strokeColor) => onStyleChange({ strokeColor })}
            />
            <Row label="Width">
              <Segmented
                value={style.strokeWidth}
                onChange={(strokeWidth) => onStyleChange({ strokeWidth })}
                options={([1, 2, 4] as const).map((width) => ({
                  value: width,
                  title: width === 1 ? "Thin" : width === 2 ? "Medium" : "Bold",
                  icon: <line x1="4" y1="12" x2="20" y2="12" strokeWidth={width} />,
                }))}
              />
            </Row>
            <Row label="Style">
              <Segmented
                value={style.strokeStyle}
                onChange={(strokeStyle) => onStyleChange({ strokeStyle })}
                options={[
                  { value: "solid", title: "Solid", icon: <line x1="4" y1="12" x2="20" y2="12" strokeWidth="2" /> },
                  { value: "dashed", title: "Dashed", icon: <line x1="4" y1="12" x2="20" y2="12" strokeWidth="2" strokeDasharray="6 3" /> },
                  { value: "dotted", title: "Dotted", icon: <line x1="4" y1="12" x2="20" y2="12" strokeWidth="2" strokeDasharray="2 3" /> },
                ]}
              />
            </Row>
          </Section>
        </>
      ) : (
        <>
          <Section title="PDFs">
            <p className="ds-empty">No PDFs in this workspace yet.</p>
          </Section>
          <Section title="Canvas">
            <Swatches colors={CANVAS_BG_COLORS} value={canvasBgColor} onChange={onCanvasBgChange} />
          </Section>
        </>
      )}
    </aside>
  );
}
