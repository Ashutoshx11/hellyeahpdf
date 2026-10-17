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
const BACKGROUND_COLORS = ["#2b4a3f", "#3d5a4f", "#4a5a40", "#3a4a5a", "#4a4a3a"];

interface ShapePropertiesPanelProps {
  style: ShapeStyle;
  onChange: (updates: Partial<ShapeStyle>) => void;
}

function ColorRow({
  colors,
  value,
  onChange,
  withTransparent,
}: {
  colors: string[];
  value: string;
  onChange: (color: string) => void;
  withTransparent?: boolean;
}) {
  const isCustom = value !== "transparent" && !colors.includes(value);
  return (
    <div className="color-picker-row">
      {withTransparent && (
        <button
          className={`color-swatch color-swatch--transparent ${value === "transparent" ? "color-swatch--selected" : ""}`}
          onClick={() => onChange("transparent")}
          title="Transparent"
        />
      )}
      {colors.map((color) => (
        <button
          key={color}
          className={`color-swatch ${value === color ? "color-swatch--selected" : ""}`}
          style={{ backgroundColor: color }}
          onClick={() => onChange(color)}
          title={color}
        />
      ))}
      <div className={`color-swatch color-swatch--custom ${isCustom ? "color-swatch--selected" : ""}`} title="Custom color">
        <input
          type="color"
          value={isCustom ? value : "#ffffff"}
          onChange={(e) => onChange(e.target.value)}
          className="color-input-hidden"
        />
      </div>
    </div>
  );
}

function OptionButtons<T extends string | number>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; title: string; icon: React.ReactNode }[];
}) {
  return (
    <div className="button-group">
      {options.map((option) => (
        <button
          key={String(option.value)}
          className={`property-btn ${value === option.value ? "property-btn--selected" : ""}`}
          onClick={() => onChange(option.value)}
          title={option.title}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round">
            {option.icon}
          </svg>
        </button>
      ))}
    </div>
  );
}

export default function ShapePropertiesPanel({ style, onChange }: ShapePropertiesPanelProps) {
  return (
    <div className="properties-panel" onWheel={(e) => e.stopPropagation()}>
      <div className="Island properties-panel__content">
        <div className="property-group">
          <label className="property-label">Stroke</label>
          <ColorRow colors={STROKE_COLORS} value={style.strokeColor} onChange={(strokeColor) => onChange({ strokeColor })} />
        </div>

        <div className="property-group">
          <label className="property-label">Background</label>
          <ColorRow
            colors={BACKGROUND_COLORS}
            value={style.backgroundColor}
            onChange={(backgroundColor) => onChange({ backgroundColor })}
            withTransparent
          />
        </div>

        <div className="property-group">
          <label className="property-label">Stroke width</label>
          <OptionButtons
            value={style.strokeWidth}
            onChange={(strokeWidth) => onChange({ strokeWidth })}
            options={([1, 2, 4] as const).map((width) => ({
              value: width,
              title: width === 1 ? "Thin" : width === 2 ? "Medium" : "Bold",
              icon: <line x1="4" y1="12" x2="20" y2="12" strokeWidth={width} />,
            }))}
          />
        </div>

        <div className="property-group">
          <label className="property-label">Stroke style</label>
          <OptionButtons
            value={style.strokeStyle}
            onChange={(strokeStyle) => onChange({ strokeStyle })}
            options={[
              { value: "solid", title: "Solid", icon: <line x1="4" y1="12" x2="20" y2="12" strokeWidth="2" /> },
              { value: "dashed", title: "Dashed", icon: <line x1="4" y1="12" x2="20" y2="12" strokeWidth="2" strokeDasharray="6 3" /> },
              { value: "dotted", title: "Dotted", icon: <line x1="4" y1="12" x2="20" y2="12" strokeWidth="2" strokeDasharray="2 3" /> },
            ]}
          />
        </div>

        <div className="property-group">
          <label className="property-label">Sloppiness</label>
          <OptionButtons
            value={style.sloppiness}
            onChange={(sloppiness) => onChange({ sloppiness })}
            options={[
              { value: "architect", title: "Architect", icon: <path d="M4 16 C8 14, 12 14, 20 16" strokeWidth="2" /> },
              { value: "artist", title: "Artist", icon: <path d="M4 16 C6 13, 10 17, 14 14 C18 11, 18 15, 20 14" strokeWidth="2" /> },
              { value: "cartoonist", title: "Cartoonist", icon: <path d="M4 16 C5 10, 8 20, 12 12 C16 4, 17 18, 20 14" strokeWidth="2" /> },
            ]}
          />
        </div>

        <div className="property-group">
          <label className="property-label">Edges</label>
          <OptionButtons
            value={style.edgeStyle}
            onChange={(edgeStyle) => onChange({ edgeStyle })}
            options={[
              { value: "sharp", title: "Sharp", icon: <rect x="5" y="5" width="14" height="14" strokeWidth="1.5" /> },
              { value: "round", title: "Round", icon: <rect x="5" y="5" width="14" height="14" rx="3" strokeWidth="1.5" /> },
            ]}
          />
        </div>

        <div className="property-group">
          <label className="property-label">Opacity</label>
          <div className="opacity-container">
            <input
              type="range"
              min="0"
              max="100"
              value={style.opacity}
              onChange={(e) => onChange({ opacity: parseInt(e.target.value) })}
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
  );
}
