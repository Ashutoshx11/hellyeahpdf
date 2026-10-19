"use client";

import React, { useState } from "react";
import FontPicker from "./FontPicker";
import type { FontOption } from "./fonts";
import { NOTE_COLORS } from "./notes";
import type { EdgeStyle, Sloppiness, StrokeStyle } from "./types";

export type TextAlign = "left" | "center" | "right";

export interface ShapeStyle {
  strokeColor: string;
  backgroundColor: string;
  strokeWidth: 1 | 2 | 4;
  strokeStyle: StrokeStyle;
  sloppiness: Sloppiness;
  edgeStyle: EdgeStyle;
  opacity: number;
  fontFamily: string;
  fontSize: number;
  textAlign: TextAlign;
  noteColor: string;
}

const STROKE_COLORS = ["#ffffff", "#ff8787", "#51cf66", "#339af0", "#fcc419", "#1e1e1e"];
const BACKGROUND_COLORS = ["#2b4a3f", "#3d5a4f", "#4a5a40", "#3a4a5a", "#4a4a3a"];
export const FONT_SIZES = [
  { value: 16, label: "S", title: "Small" },
  { value: 20, label: "M", title: "Medium" },
  { value: 28, label: "L", title: "Large" },
  { value: 36, label: "XL", title: "Extra large" },
];

/** Which property groups apply to what's being drawn or selected. */
export interface PanelMode {
  shape: boolean;
  text: boolean;
  note: boolean;
}

interface ShapePropertiesPanelProps {
  style: ShapeStyle;
  mode: PanelMode;
  fonts: FontOption[];
  onAddFont: (font: FontOption & { bytes?: ArrayBuffer }) => void;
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

function TextSections({ style, fonts, onAddFont, onChange }: Omit<ShapePropertiesPanelProps, "mode">) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const quick = fonts.filter((f) => f.source === "builtin").slice(0, 3);
  const current = fonts.find((f) => f.family === style.fontFamily);
  const isQuick = quick.some((f) => f.family === style.fontFamily);

  return (
    <>
      <div className="property-group property-group--relative">
        <label className="property-label">Font family</label>
        <div className="button-group">
          {quick.map((font) => (
            <button
              key={font.family}
              className={`property-btn property-btn--text ${style.fontFamily === font.family ? "property-btn--selected" : ""}`}
              style={{ fontFamily: font.family }}
              onClick={() => onChange({ fontFamily: font.family })}
              title={font.label}
            >
              {font.label === "Code" ? "</>" : "Aa"}
            </button>
          ))}
          <div className="button-group__divider" />
          <button
            className={`property-btn property-btn--text property-btn--wide ${!isQuick ? "property-btn--selected" : ""}`}
            onClick={() => setPickerOpen((o) => !o)}
            title="More fonts: Google Fonts and your own"
          >
            <span className="property-btn__font-name" style={{ fontFamily: style.fontFamily }}>
              {!isQuick && current ? current.label : "More…"}
            </span>
          </button>
        </div>
        {pickerOpen && (
          <FontPicker
            value={style.fontFamily}
            fonts={fonts}
            onChange={(fontFamily) => onChange({ fontFamily })}
            onAddFont={onAddFont}
            onClose={() => setPickerOpen(false)}
          />
        )}
      </div>

      <div className="property-group">
        <label className="property-label">Font size</label>
        <div className="button-group">
          {FONT_SIZES.map((size) => (
            <button
              key={size.value}
              className={`property-btn property-btn--text ${style.fontSize === size.value ? "property-btn--selected" : ""}`}
              onClick={() => onChange({ fontSize: size.value })}
              title={size.title}
            >
              {size.label}
            </button>
          ))}
        </div>
      </div>

      <div className="property-group">
        <label className="property-label">Text align</label>
        <OptionButtons
          value={style.textAlign}
          onChange={(textAlign) => onChange({ textAlign })}
          options={[
            { value: "left", title: "Left", icon: <path d="M4 7h16M4 12h10M4 17h13" strokeWidth="1.8" /> },
            { value: "center", title: "Center", icon: <path d="M4 7h16M7 12h10M5.5 17h13" strokeWidth="1.8" /> },
            { value: "right", title: "Right", icon: <path d="M4 7h16M10 12h10M7 17h13" strokeWidth="1.8" /> },
          ]}
        />
      </div>
    </>
  );
}

export default function ShapePropertiesPanel({ style, mode, fonts, onAddFont, onChange }: ShapePropertiesPanelProps) {
  return (
    <div className="properties-panel" onWheel={(e) => e.stopPropagation()}>
      <div className="Island properties-panel__content">
        <div className="property-group">
          <label className="property-label">Stroke</label>
          <ColorRow colors={STROKE_COLORS} value={style.strokeColor} onChange={(strokeColor) => onChange({ strokeColor })} />
        </div>

        {mode.note && (
          <div className="property-group">
            <label className="property-label">Note color</label>
            <ColorRow colors={NOTE_COLORS} value={style.noteColor} onChange={(noteColor) => onChange({ noteColor })} />
          </div>
        )}

        {mode.text && <TextSections style={style} fonts={fonts} onAddFont={onAddFont} onChange={onChange} />}

        {mode.shape && (
        <>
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
        </>
        )}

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
