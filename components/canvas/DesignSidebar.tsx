"use client";

import React, { useEffect, useRef, useState } from "react";
import type { StrokeStyle } from "./types";
import { PAGE_SIZES, type PageAdjustments } from "./pdf/scene";
import { PAGE_TEMPLATES, type PageTemplate } from "./pdf/templates";
import "./design-sidebar.css";

export const CANVAS_BG_COLORS = ["#121212", "#1e1e1e", "#2d2d2d", "#3d3d3d", "#232329"];
/** Light-theme counterparts of `CANVAS_BG_COLORS`, index for index. */
export const LIGHT_CANVAS_BG_COLORS = ["#ffffff", "#f8f9fa", "#f1f3f5", "#fffce8", "#fdf8f6"];

export const canvasBgPresets = (theme: "light" | "dark") => (theme === "light" ? LIGHT_CANVAS_BG_COLORS : CANVAS_BG_COLORS);

/** A preset background shown in the current theme's palette; custom colors stay as they are. */
export function themedCanvasBg(color: string, theme: "light" | "dark") {
  const [from, to] = theme === "light" ? [CANVAS_BG_COLORS, LIGHT_CANVAS_BG_COLORS] : [LIGHT_CANVAS_BG_COLORS, CANVAS_BG_COLORS];
  const i = from.indexOf(color);
  return i >= 0 ? to[i] : color;
}

export type AlignKind = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";
export type ZoomAction = "in" | "out" | "reset" | "fit";
export type ExportFormat = "png" | "jpg";

export interface ExportSetting {
  id: number;
  scale: number;
  format: ExportFormat;
}

export interface SelectionInfo {
  label: string;
  count: number;
  bounds: { x: number; y: number; width: number; height: number };
  angle: number;
  opacity: number;
  cornerRadius: number | null;
  fill: string;
  stroke: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  shadow: boolean;
}

export type DocumentInfo =
  | { kind: "frame"; name: string; pageCount: number; bounds: SelectionInfo["bounds"] }
  | {
      kind: "page";
      frameName: string;
      index: number;
      total: number;
      /** On-canvas size after crop, rotation and scale, in points. */
      width: number;
      height: number;
      scale: number;
      rotation: number;
      cropped: boolean;
      cropping: boolean;
      sizeLabel: string;
      contentType: "pdf" | "image" | "blank";
      template: PageTemplate | null;
      adjust: PageAdjustments;
      /** Pages selected in total (Shift/Ctrl-click); per-page sections are hidden when more than one. */
      selectedCount: number;
      /** Objects changed in object mode. */
      editCount: number;
    }
  | {
      /** A PDF object picked in object mode (double-click a page). */
      kind: "object";
      label: string;
      pageLabel: string;
      /** Position on the page in points, from its top-left corner. */
      x: number;
      y: number;
      width: number;
      height: number;
      text: string | null;
      fontSize: number | null;
      color: string | null;
      edited: boolean;
      /** Index of the object, so per-object fields reset when another one is picked. */
      index: number;
    }
  | { kind: "object-mode"; pageLabel: string; objectCount: number | null; editCount: number };

export interface DocActions {
  renameFrame: (name: string) => void;
  framePosition: (pos: { x?: number; y?: number }) => void;
  rotate: (delta: 90 | -90) => void;
  addBlankPage: (template?: PageTemplate) => void;
  newPdfFromSelection: () => void;
  setScale: (scale: number) => void;
  /** Blank pages take this size; PDF and image pages scale to fit inside it. */
  setPageSize: (width: number, height: number) => void;
  matchPageSizes: (target: "widest" | { width: number; height: number }) => void;
  setTemplate: (template: PageTemplate | null) => void;
  toggleCrop: () => void;
  resetCrop: () => void;
  adjust: (updates: Partial<PageAdjustments>) => void;
  resetAdjust: () => void;
  exportPdf: () => void;
  exportPng: (pixelsPerPoint: number) => void;
  exportAll: () => void;
  editObjects: () => void;
  resetEdits: () => void;
  exitObjectMode: () => void;
  objectPosition: (pos: { x?: number; y?: number }) => void;
  objectColor: (color: string) => void;
  objectText: (text: string) => void;
  deleteObject: () => void;
  resetObject: () => void;
}

export interface PdfListItem {
  id: string;
  name: string;
  pageCount: number;
}

interface DesignSidebarProps {
  zoom: number;
  onZoom: (action: ZoomAction) => void;
  onShare: () => void;
  selection: SelectionInfo | null;
  documentInfo: DocumentInfo | null;
  pdfs: PdfListItem[];
  onFocusPdf: (id: string) => void;
  docActions: DocActions;
  onOpenPdfs: () => void;
  onPosition: (pos: { x?: number; y?: number }) => void;
  onResize: (size: { width?: number; height?: number }) => void;
  onRotate: (degrees: number) => void;
  onFlip: (axis: "h" | "v") => void;
  onAlign: (kind: AlignKind) => void;
  onOpacity: (opacity: number) => void;
  onCornerRadius: (radius: number) => void;
  onFill: (color: string) => void;
  onStroke: (updates: { color?: string; width?: number; style?: StrokeStyle }) => void;
  onShadow: (enabled: boolean) => void;
  canvasBgColor: string;
  onCanvasBgChange: (color: string) => void;
  theme: "light" | "dark";
  onExport: (settings: ExportSetting[]) => void;
}

const svg = (children: React.ReactNode, size = 16) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

const Icons = {
  plus: svg(<path d="M8 3v10M3 8h10" />),
  minus: svg(<path d="M3 8h10" />),
  chevron: svg(<path d="M5 6.5l3 3 3-3" />, 12),
  alignLeft: svg(<><path d="M2.5 2v12" /><rect x="5" y="4" width="8" height="3" rx=".5" /><rect x="5" y="9" width="5" height="3" rx=".5" /></>),
  alignHCenter: svg(<><path d="M8 2v12" /><rect x="3" y="4" width="10" height="3" rx=".5" /><rect x="5" y="9" width="6" height="3" rx=".5" /></>),
  alignRight: svg(<><path d="M13.5 2v12" /><rect x="3" y="4" width="8" height="3" rx=".5" /><rect x="6" y="9" width="5" height="3" rx=".5" /></>),
  alignTop: svg(<><path d="M2 2.5h12" /><rect x="4" y="5" width="3" height="8" rx=".5" /><rect x="9" y="5" width="3" height="5" rx=".5" /></>),
  alignVCenter: svg(<><path d="M2 8h12" /><rect x="4" y="3" width="3" height="10" rx=".5" /><rect x="9" y="5" width="3" height="6" rx=".5" /></>),
  alignBottom: svg(<><path d="M2 13.5h12" /><rect x="4" y="3" width="3" height="8" rx=".5" /><rect x="9" y="6" width="3" height="5" rx=".5" /></>),
  angle: svg(<><path d="M3 13h10" /><path d="M3 13L11 4" /><path d="M7 13a4 4 0 0 0-1.2-2.8" /></>, 12),
  rotate90: svg(<><path d="M12.5 7.5A4.5 4.5 0 1 1 8 3h2" /><path d="M9 1l2 2-2 2" /></>),
  flipH: svg(<><path d="M8 2v12" strokeDasharray="1.5 1.5" /><path d="M6 4L2 12h4zM10 4l4 8h-4z" /></>),
  flipV: svg(<><path d="M2 8h12" strokeDasharray="1.5 1.5" /><path d="M4 6L12 2v4zM4 10l8 4v-4z" /></>),
  radius: svg(<path d="M3 13V8a5 5 0 0 1 5-5h5" />, 12),
  opacity: svg(<><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" /><path d="M2.5 13.5l11-11" /></>, 12),
  strokeWeight: svg(<><path d="M3 4h10" strokeWidth="1" /><path d="M3 8h10" strokeWidth="2" /><path d="M3 12.5h10" strokeWidth="3" /></>, 12),
  shadow: svg(<><rect x="2.5" y="2.5" width="9" height="9" rx="1" /><path d="M13.5 5v8.5H5" /></>),
  eye: svg(<><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="2" /></>),
  file: svg(<><path d="M4 1.5h5.5L12.5 4.5v10h-8.5z" /><path d="M9.5 1.5v3h3" /></>, 14),
  rotateLeft: svg(<><path d="M3.5 7.5A4.5 4.5 0 1 0 8 3H6" /><path d="M7 1L5 3l2 2" /></>),
  crop: svg(<><path d="M4 1.5V12h10.5" /><path d="M1.5 4H12v10.5" /></>),
  reset: svg(<><path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9" /><path d="M2.5 2v3h3" /></>, 14),
  addPage: svg(<><path d="M4 1.5h5.5L12.5 4.5v10h-8.5z" /><path d="M8.25 7v5M5.75 9.5h5" /></>),
  eyeOff: svg(<><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><path d="M2 14L14 2" /></>),
  portrait: svg(<rect x="4" y="2" width="8" height="12" rx="1" />),
  landscape: svg(<rect x="2" y="4" width="12" height="8" rx="1" />),
};

function NumberField({
  label,
  value,
  onCommit,
  suffix,
  min,
  max,
  step = 1,
  disabled,
  title,
}: {
  label: React.ReactNode;
  value: number;
  onCommit: (value: number) => void;
  suffix?: string;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  title?: string;
}) {
  const display = formatNumber(value);
  const [draft, setDraft] = useState<string | null>(null);
  const scrubRef = useRef<{ startX: number; startValue: number } | null>(null);

  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));

  const commitDraft = () => {
    if (draft === null) return;
    const parsed = parseFloat(draft);
    if (!Number.isNaN(parsed)) onCommit(clamp(parsed));
    setDraft(null);
  };

  return (
    <label className={`fg-field ${disabled ? "fg-field--disabled" : ""}`} title={title}>
      <span
        className="fg-field__label"
        onPointerDown={(e) => {
          if (disabled) return;
          e.preventDefault();
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          scrubRef.current = { startX: e.clientX, startValue: value };
        }}
        onPointerMove={(e) => {
          const scrub = scrubRef.current;
          if (!scrub) return;
          const delta = Math.round((e.clientX - scrub.startX) / 2) * step;
          onCommit(clamp(scrub.startValue + delta));
        }}
        onPointerUp={() => {
          scrubRef.current = null;
        }}
      >
        {label}
      </span>
      <input
        className="fg-field__input"
        value={draft ?? display}
        disabled={disabled}
        onFocus={(e) => {
          setDraft(display);
          e.target.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setDraft(null);
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const delta = (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            const next = clamp(value + delta);
            onCommit(next);
            setDraft(formatNumber(next));
          }
        }}
      />
      {suffix && <span className="fg-field__suffix">{suffix}</span>}
    </label>
  );
}

function formatNumber(n: number) {
  return String(Math.round(n * 100) / 100);
}

function HexField({ color, onCommit }: { color: string; onCommit: (color: string) => void }) {
  const display = color.replace("#", "").toUpperCase();
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const value = draft.trim().replace("#", "");
    if (/^[0-9a-fA-F]{6}$/.test(value)) onCommit(`#${value.toLowerCase()}`);
    else if (/^[0-9a-fA-F]{3}$/.test(value)) onCommit(`#${value.split("").map((c) => c + c).join("").toLowerCase()}`);
    setDraft(null);
  };

  return (
    <input
      className="fg-hex"
      value={draft ?? display}
      onFocus={(e) => {
        setDraft(display);
        e.target.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(null);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function ColorRow({
  color,
  onChange,
  onRemove,
  trailing,
}: {
  color: string;
  onChange: (color: string) => void;
  onRemove?: () => void;
  trailing?: React.ReactNode;
}) {
  return (
    <div className="fg-paint-row">
      <div className="fg-paint">
        <label className="fg-chip" style={{ backgroundColor: color }}>
          <input type="color" value={color.startsWith("#") && color.length === 7 ? color : "#ffffff"} onChange={(e) => onChange(e.target.value)} />
        </label>
        <HexField color={color} onCommit={onChange} />
        {trailing}
      </div>
      {onRemove && (
        <button className="fg-icon-btn" onClick={onRemove} title="Remove">
          {Icons.minus}
        </button>
      )}
    </div>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <section className={`fg-section ${children ? "" : "fg-section--empty"}`}>
      <div className="fg-section__header">
        <h3 className="fg-section__title">{title}</h3>
        {action}
      </div>
      {children && <div className="fg-section__body">{children}</div>}
    </section>
  );
}

function SubLabel({ children }: { children: React.ReactNode }) {
  return <div className="fg-sublabel">{children}</div>;
}

function IconButton({
  icon,
  title,
  onClick,
  disabled,
  active,
}: {
  icon: React.ReactNode;
  title: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button className={`fg-icon-btn ${active ? "fg-icon-btn--active" : ""}`} onClick={onClick} title={title} disabled={disabled}>
      {icon}
    </button>
  );
}

function ZoomMenu({ zoom, onZoom }: { zoom: number; onZoom: (action: ZoomAction) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const items: { action: ZoomAction; label: string; shortcut: string }[] = [
    { action: "in", label: "Zoom in", shortcut: "Ctrl+=" },
    { action: "out", label: "Zoom out", shortcut: "Ctrl+-" },
    { action: "fit", label: "Zoom to fit", shortcut: "Shift+1" },
    { action: "reset", label: "Zoom to 100%", shortcut: "Ctrl+0" },
  ];

  return (
    <div className="fg-zoom" ref={ref}>
      <button className="fg-zoom__trigger" onClick={() => setOpen((o) => !o)}>
        {Math.round(zoom * 100)}% {Icons.chevron}
      </button>
      {open && (
        <div className="fg-menu">
          {items.map((item) => (
            <button
              key={item.action}
              className="fg-menu__item"
              onClick={() => {
                onZoom(item.action);
                setOpen(false);
              }}
            >
              <span>{item.label}</span>
              <span className="fg-menu__shortcut">{item.shortcut}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ExportSection({ name, onExport }: { name: string; onExport: (settings: ExportSetting[]) => void }) {
  const [settings, setSettings] = useState<ExportSetting[]>([]);
  const nextId = useRef(1);

  const add = () => setSettings((prev) => [...prev, { id: nextId.current++, scale: prev.length === 0 ? 1 : 2, format: "png" }]);
  const update = (id: number, updates: Partial<ExportSetting>) =>
    setSettings((prev) => prev.map((s) => (s.id === id ? { ...s, ...updates } : s)));

  return (
    <Section title="Export" action={<IconButton icon={Icons.plus} title="Add export setting" onClick={add} />}>
      {settings.length > 0 ? (
        <>
          {settings.map((setting) => (
            <div key={setting.id} className="fg-export-row">
              <select
                className="fg-select"
                value={setting.scale}
                onChange={(e) => update(setting.id, { scale: parseFloat(e.target.value) })}
              >
                {[0.5, 1, 2, 3, 4].map((s) => (
                  <option key={s} value={s}>
                    {s}x
                  </option>
                ))}
              </select>
              <select
                className="fg-select"
                value={setting.format}
                onChange={(e) => update(setting.id, { format: e.target.value as ExportFormat })}
              >
                <option value="png">PNG</option>
                <option value="jpg">JPG</option>
              </select>
              <IconButton
                icon={Icons.minus}
                title="Remove"
                onClick={() => setSettings((prev) => prev.filter((s) => s.id !== setting.id))}
              />
            </div>
          ))}
          <button className="fg-button" onClick={() => onExport(settings)}>
            Export {name}
          </button>
        </>
      ) : null}
    </Section>
  );
}

function NameField({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() && draft.trim() !== value) onCommit(draft.trim());
    setDraft(null);
  };
  return (
    <input
      className="fg-name-input"
      value={draft ?? value}
      onFocus={(e) => {
        setDraft(value);
        e.target.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(null);
          (e.target as HTMLInputElement).blur();
        }
      }}
      aria-label="Name"
    />
  );
}

function DocExportSection({ label, actions, pngScales = true }: { label: string; actions: DocActions; pngScales?: boolean }) {
  const [scale, setScale] = useState(2);
  return (
    <Section title="Export">
      <button className="fg-button fg-button--primary" onClick={actions.exportPdf}>
        Export {label} as PDF
      </button>
      {pngScales && (
        <div className="fg-export-row">
          <select className="fg-select" value={scale} onChange={(e) => setScale(parseFloat(e.target.value))}>
            {[1, 2, 3, 4].map((s) => (
              <option key={s} value={s}>
                {s}x
              </option>
            ))}
          </select>
          <button className="fg-button fg-button--inline" onClick={() => actions.exportPng(scale)}>
            PNG
          </button>
        </div>
      )}
    </Section>
  );
}

function FrameSections({ info, actions }: { info: Extract<DocumentInfo, { kind: "frame" }>; actions: DocActions }) {
  return (
    <>
      <div className="fg-layer-title fg-layer-title--stacked">
        <NameField value={info.name} onCommit={actions.renameFrame} />
        <span className="fg-layer-subtitle">PDF · {info.pageCount} {info.pageCount === 1 ? "page" : "pages"}</span>
      </div>
      <Section title="Position">
        <div className="fg-grid-2">
          <NumberField label="X" value={info.bounds.x} onCommit={(x) => actions.framePosition({ x })} />
          <NumberField label="Y" value={info.bounds.y} onCommit={(y) => actions.framePosition({ y })} />
        </div>
      </Section>
      <Section title="Pages" action={<IconButton icon={Icons.addPage} title="Add blank page" onClick={() => actions.addBlankPage()} />}>
        <SubLabel>Rotate all pages</SubLabel>
        <div className="fg-btn-group fg-btn-group--fit">
          <IconButton icon={Icons.rotateLeft} title="Rotate left" onClick={() => actions.rotate(-90)} />
          <IconButton icon={Icons.rotate90} title="Rotate right (Shift+R)" onClick={() => actions.rotate(90)} />
        </div>
        <p className="fg-hint">Drag pages to reorder them or move them into another PDF.</p>
      </Section>
      <Section title="Layout">
        <SubLabel>Dimensions</SubLabel>
        <div className="fg-grid-2">
          <NumberField label="W" value={info.bounds.width} disabled title="Frames size themselves to their pages" onCommit={() => {}} />
          <NumberField label="H" value={info.bounds.height} disabled title="Frames size themselves to their pages" onCommit={() => {}} />
        </div>
        <SubLabel>Make all pages the same size</SubLabel>
        <select
          className="fg-select fg-select--full"
          value=""
          onChange={(e) => {
            const value = e.target.value;
            if (value === "widest") actions.matchPageSizes("widest");
            const preset = PAGE_SIZES.find((s) => s.name === value);
            if (preset) actions.matchPageSizes({ width: preset.width, height: preset.height });
          }}
        >
          <option value="" disabled>
            Choose…
          </option>
          <option value="widest">Match the widest page</option>
          {PAGE_SIZES.map((s) => (
            <option key={s.name} value={s.name}>
              Fit to {s.name}
            </option>
          ))}
        </select>
      </Section>
      <DocExportSection label="PDF" actions={actions} />
    </>
  );
}

const ADJUSTMENTS: { key: keyof PageAdjustments; label: string }[] = [
  { key: "exposure", label: "Exposure" },
  { key: "contrast", label: "Contrast" },
  { key: "saturation", label: "Saturation" },
  { key: "temperature", label: "Temperature" },
  { key: "tint", label: "Tint" },
];

function SliderRow({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <div className="fg-slider-row">
      <span className="fg-slider-row__label">{label}</span>
      <input
        type="range"
        min={-100}
        max={100}
        value={value}
        className="fg-slider"
        style={{ "--fill": `${(value + 100) / 2}%` } as React.CSSProperties}
        onChange={(e) => onChange(parseInt(e.target.value, 10))}
        onDoubleClick={() => onChange(0)}
      />
      <span className="fg-slider-row__value">{value}</span>
    </div>
  );
}

function PageSections({ info, actions }: { info: Extract<DocumentInfo, { kind: "page" }>; actions: DocActions }) {
  const adjusted = ADJUSTMENTS.some(({ key }) => info.adjust[key] !== 0);
  const kind = info.contentType === "image" ? "Image" : info.contentType === "blank" ? "Blank page" : "Page";
  const landscape = info.width > info.height;
  const short = Math.min(info.width, info.height);
  const long = Math.max(info.width, info.height);
  const currentPreset = PAGE_SIZES.find((s) => Math.abs(s.width - short) < 3 && Math.abs(s.height - long) < 3);
  if (info.selectedCount > 1) {
    return (
      <>
        <div className="fg-layer-title fg-layer-title--stacked">
          <span>{info.selectedCount} pages</span>
          <span className="fg-layer-subtitle">Shift-click pages to add or remove</span>
        </div>
        <Section title="Transform">
          <SubLabel>Rotate all</SubLabel>
          <div className="fg-btn-group fg-btn-group--fit">
            <IconButton icon={Icons.rotateLeft} title="Rotate left" onClick={() => actions.rotate(-90)} />
            <IconButton icon={Icons.rotate90} title="Rotate right (Shift+R)" onClick={() => actions.rotate(90)} />
          </div>
        </Section>
        <Section title="Pages">
          <button className="fg-button" onClick={actions.newPdfFromSelection}>
            New PDF from selection
          </button>
          <p className="fg-hint">Drag them into another PDF to move them; hold Alt while dropping to copy.</p>
        </Section>
        <DocExportSection label={`${info.selectedCount} pages`} actions={actions} />
      </>
    );
  }
  return (
    <>
      <div className="fg-layer-title fg-layer-title--stacked">
        <span>
          {kind} {info.index + 1}
        </span>
        <span className="fg-layer-subtitle">
          {info.frameName} · {info.index + 1} of {info.total}
        </span>
      </div>
      <Section title="Transform">
        <SubLabel>Rotation</SubLabel>
        <div className="fg-rotation-row">
          <NumberField label={Icons.angle} value={info.rotation} suffix="°" disabled onCommit={() => {}} />
          <div className="fg-btn-group">
            <IconButton icon={Icons.rotateLeft} title="Rotate left" onClick={() => actions.rotate(-90)} />
            <IconButton icon={Icons.rotate90} title="Rotate right (Shift+R)" onClick={() => actions.rotate(90)} />
          </div>
        </div>
        <SubLabel>Crop</SubLabel>
        <div className="fg-crop-row">
          <button className={`fg-button fg-button--inline ${info.cropping ? "fg-button--active" : ""}`} onClick={actions.toggleCrop}>
            {Icons.crop}
            <span>{info.cropping ? "Done" : "Crop"}</span>
            <kbd>{info.cropping ? "Enter" : "Ctrl+drag"}</kbd>
          </button>
          <IconButton icon={Icons.reset} title="Reset crop" onClick={actions.resetCrop} disabled={!info.cropped} />
        </div>
      </Section>
      <Section title="Layout">
        <SubLabel>Dimensions (pt)</SubLabel>
        <div className="fg-grid-2">
          <NumberField label="W" value={info.width} min={10} onCommit={(w) => actions.setScale((info.scale * w) / info.width)} />
          <NumberField label="H" value={info.height} min={10} onCommit={(h) => actions.setScale((info.scale * h) / info.height)} />
        </div>
        <div className="fg-grid-2">
          <NumberField label="%" value={Math.round(info.scale * 100)} min={10} max={800} onCommit={(pct) => actions.setScale(pct / 100)} />
          <div className="fg-info-row fg-info-row--inline">
            <span>{info.sizeLabel}</span>
          </div>
        </div>
        <SubLabel>{info.contentType === "blank" ? "Page size" : "Fit to paper"}</SubLabel>
        <div className="fg-preset-row">
          <select
            className="fg-select"
            value={currentPreset?.name ?? ""}
            onChange={(e) => {
              const preset = PAGE_SIZES.find((s) => s.name === e.target.value);
              if (preset) actions.setPageSize(landscape ? preset.height : preset.width, landscape ? preset.width : preset.height);
            }}
          >
            <option value="" disabled>
              Custom
            </option>
            {PAGE_SIZES.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name} · {s.width}×{s.height}
              </option>
            ))}
          </select>
          <div className="fg-btn-group">
            <IconButton
              icon={Icons.portrait}
              title="Portrait"
              active={!landscape}
              onClick={() => landscape && actions.setPageSize(Math.min(info.width, info.height), Math.max(info.width, info.height))}
            />
            <IconButton
              icon={Icons.landscape}
              title="Landscape"
              active={landscape}
              onClick={() => !landscape && actions.setPageSize(Math.max(info.width, info.height), Math.min(info.width, info.height))}
            />
          </div>
        </div>
      </Section>
      {info.contentType === "blank" && (
        <Section title="Template">
          <div className="fg-template-row">
            {[{ id: null, label: "Plain" }, ...PAGE_TEMPLATES].map((t) => (
              <button
                key={t.id ?? "plain"}
                className={`fg-template ${info.template === t.id ? "is-active" : ""}`}
                onClick={() => actions.setTemplate(t.id)}
              >
                <span className={`fg-template__swatch fg-template__swatch--${t.id ?? "plain"}`} />
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </Section>
      )}
      {info.contentType !== "blank" && (
        <Section
          title="Adjust"
          action={adjusted ? <IconButton icon={Icons.reset} title="Reset adjustments" onClick={actions.resetAdjust} /> : undefined}
        >
          {ADJUSTMENTS.map(({ key, label }) => (
            <SliderRow key={key} label={label} value={info.adjust[key]} onChange={(value) => actions.adjust({ [key]: value })} />
          ))}
          {adjusted && info.contentType === "pdf" && (
            <p className="fg-hint">Adjusted pages are flattened to an image when exported; text won&apos;t be selectable.</p>
          )}
        </Section>
      )}
      {info.contentType === "pdf" && (
        <Section title="Content">
          <button className="fg-button" onClick={actions.editObjects}>
            Edit text &amp; objects <kbd>Dbl-click</kbd>
          </button>
          {info.editCount > 0 && (
            <button className="fg-button" onClick={actions.resetEdits}>
              Reset {info.editCount} object {info.editCount === 1 ? "change" : "changes"}
            </button>
          )}
        </Section>
      )}
      <DocExportSection label="page" actions={actions} />
    </>
  );
}

function ObjectModeSections({ info, actions }: { info: Extract<DocumentInfo, { kind: "object-mode" }>; actions: DocActions }) {
  return (
    <>
      <div className="fg-layer-title fg-layer-title--stacked">
        <span>Editing PDF objects</span>
        <span className="fg-layer-subtitle">{info.pageLabel}</span>
      </div>
      <Section title="Objects">
        <p className="fg-hint">
          {info.objectCount === null
            ? "Reading the page…"
            : `${info.objectCount} ${info.objectCount === 1 ? "object" : "objects"} on this page. Click one to select it, drag to move it.`}
        </p>
        {info.editCount > 0 && (
          <button className="fg-button" onClick={actions.resetEdits}>
            Reset {info.editCount} {info.editCount === 1 ? "change" : "changes"}
          </button>
        )}
        <button className="fg-button" onClick={actions.exitObjectMode}>
          Done <kbd>Esc</kbd>
        </button>
      </Section>
    </>
  );
}

function ObjectTextField({ value, onCommit }: { value: string; onCommit: (text: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <textarea
      className="fg-textarea"
      rows={Math.min(6, Math.max(2, Math.ceil(value.length / 32)))}
      value={draft ?? value}
      onFocus={() => setDraft(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
        if (e.key === "Escape") {
          setDraft(null);
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
      aria-label="Text"
    />
  );
}

function ObjectSections({ info, actions }: { info: Extract<DocumentInfo, { kind: "object" }>; actions: DocActions }) {
  return (
    <>
      <div className="fg-layer-title fg-layer-title--stacked">
        <span>{info.label}</span>
        <span className="fg-layer-subtitle">{info.pageLabel} · PDF object</span>
      </div>
      <Section title="Position">
        <div className="fg-grid-2">
          <NumberField label="X" value={info.x} onCommit={(x) => actions.objectPosition({ x })} />
          <NumberField label="Y" value={info.y} onCommit={(y) => actions.objectPosition({ y })} />
        </div>
        <div className="fg-grid-2">
          <NumberField label="W" value={info.width} disabled onCommit={() => {}} />
          <NumberField label="H" value={info.height} disabled onCommit={() => {}} />
        </div>
      </Section>
      {info.text !== null && (
        <Section title="Text">
          <ObjectTextField value={info.text} onCommit={actions.objectText} />
          {info.fontSize !== null && <p className="fg-hint">{info.fontSize} pt · keeps the PDF&apos;s own font</p>}
          <p className="fg-hint">Characters the embedded font doesn&apos;t include can&apos;t be shown; cover with whiteout and type over it instead.</p>
        </Section>
      )}
      {info.color !== null && (
        <Section title="Fill">
          <ColorRow color={info.color} onChange={actions.objectColor} />
        </Section>
      )}
      <Section title="Object">
        {info.edited && (
          <button className="fg-button" onClick={actions.resetObject}>
            Reset changes
          </button>
        )}
        <button className="fg-button fg-button--danger" onClick={actions.deleteObject}>
          Delete object <kbd>Del</kbd>
        </button>
      </Section>
    </>
  );
}

function PdfList({ pdfs, onFocusPdf, onOpenPdfs, docActions }: Pick<DesignSidebarProps, "pdfs" | "onFocusPdf" | "onOpenPdfs" | "docActions">) {
  return (
    <Section title="PDFs" action={<IconButton icon={Icons.plus} title="Open PDFs (Ctrl+O)" onClick={onOpenPdfs} />}>
      {pdfs.length === 0 ? (
        <p className="fg-empty">Drop PDFs or images anywhere on the canvas, or paste them with Ctrl+V.</p>
      ) : (
        <div className="fg-list">
          {pdfs.map((pdf) => (
            <button key={pdf.id} className="fg-list__item" onClick={() => onFocusPdf(pdf.id)} title="Zoom to PDF">
              <span className="fg-list__icon">{Icons.file}</span>
              <span className="fg-list__name">{pdf.name}</span>
              <span className="fg-list__meta">{pdf.pageCount}</span>
            </button>
          ))}
        </div>
      )}
      {pdfs.length > 0 && (
        <button className="fg-button fg-button--primary" onClick={docActions.exportAll}>
          {pdfs.length === 1 ? "Export PDF" : `Export all ${pdfs.length} PDFs (.zip)`}
        </button>
      )}
    </Section>
  );
}

export default function DesignSidebar(props: DesignSidebarProps) {
  const { zoom, onZoom, onShare, selection, documentInfo, canvasBgColor, onCanvasBgChange, theme, onExport } = props;

  let body: React.ReactNode;
  if (selection) {
    body = <SelectionSections {...props} selection={selection} />;
  } else if (documentInfo?.kind === "frame") {
    body = <FrameSections info={documentInfo} actions={props.docActions} />;
  } else if (documentInfo?.kind === "page") {
    body = <PageSections info={documentInfo} actions={props.docActions} />;
  } else if (documentInfo?.kind === "object") {
    body = <ObjectSections key={documentInfo.index} info={documentInfo} actions={props.docActions} />;
  } else if (documentInfo?.kind === "object-mode") {
    body = <ObjectModeSections info={documentInfo} actions={props.docActions} />;
  }

  return (
    <aside className="design-sidebar" onWheel={(e) => e.stopPropagation()}>
      <div className="fg-topbar">
        <button className="fg-share" onClick={onShare}>
          Share
        </button>
      </div>
      <div className="fg-tabs-row">
        <div className="fg-tabs">
          <span className="fg-tab fg-tab--active">Design</span>
        </div>
        <ZoomMenu zoom={zoom} onZoom={onZoom} />
      </div>

      {body ?? (
        <>
          <div className="fg-layer-title">
            <span>Canvas</span>
          </div>
          <Section title="Page">
            <ColorRow color={canvasBgColor} onChange={onCanvasBgChange} trailing={<span className="fg-paint__pct">100 %</span>} />
            <div className="fg-preset-swatches">
              {canvasBgPresets(theme).map((color) => (
                <button
                  key={color}
                  className={`fg-preset ${canvasBgColor === color ? "fg-preset--selected" : ""}`}
                  style={{ backgroundColor: color }}
                  onClick={() => onCanvasBgChange(color)}
                  title={color}
                />
              ))}
            </div>
          </Section>
          <PdfList pdfs={props.pdfs} onFocusPdf={props.onFocusPdf} onOpenPdfs={props.onOpenPdfs} docActions={props.docActions} />
          <ExportSection name="canvas" onExport={onExport} />
        </>
      )}
    </aside>
  );
}

function SelectionSections({
  selection,
  onPosition,
  onResize,
  onRotate,
  onFlip,
  onAlign,
  onOpacity,
  onCornerRadius,
  onFill,
  onStroke,
  onShadow,
  onExport,
}: DesignSidebarProps & { selection: SelectionInfo }) {
  const { bounds } = selection;
  const multi = selection.count > 1;
  const hasFill = selection.fill !== "transparent";
  const hasStroke = selection.stroke !== "transparent";

  return (
    <>
      <div className="fg-layer-title">
        <span>{selection.label}</span>
      </div>

      <Section title="Position">
        <SubLabel>Alignment</SubLabel>
        <div className="fg-align-row">
          <div className="fg-btn-group">
            <IconButton icon={Icons.alignLeft} title="Align left" onClick={() => onAlign("left")} disabled={!multi} />
            <IconButton icon={Icons.alignHCenter} title="Align horizontal centers" onClick={() => onAlign("hcenter")} disabled={!multi} />
            <IconButton icon={Icons.alignRight} title="Align right" onClick={() => onAlign("right")} disabled={!multi} />
          </div>
          <div className="fg-btn-group">
            <IconButton icon={Icons.alignTop} title="Align top" onClick={() => onAlign("top")} disabled={!multi} />
            <IconButton icon={Icons.alignVCenter} title="Align vertical centers" onClick={() => onAlign("vcenter")} disabled={!multi} />
            <IconButton icon={Icons.alignBottom} title="Align bottom" onClick={() => onAlign("bottom")} disabled={!multi} />
          </div>
        </div>
        <SubLabel>Position</SubLabel>
        <div className="fg-grid-2">
          <NumberField label="X" value={bounds.x} onCommit={(x) => onPosition({ x })} />
          <NumberField label="Y" value={bounds.y} onCommit={(y) => onPosition({ y })} />
        </div>
        <SubLabel>Rotation</SubLabel>
        <div className="fg-rotation-row">
          <NumberField
            label={Icons.angle}
            value={selection.angle}
            suffix="°"
            disabled={multi}
            onCommit={(deg) => onRotate(deg)}
          />
          <div className="fg-btn-group">
            <IconButton icon={Icons.rotate90} title="Rotate 90°" onClick={() => onRotate(selection.angle + 90)} disabled={multi} />
            <IconButton icon={Icons.flipH} title="Flip horizontal" onClick={() => onFlip("h")} />
            <IconButton icon={Icons.flipV} title="Flip vertical" onClick={() => onFlip("v")} />
          </div>
        </div>
      </Section>

      <Section title="Layout">
        <SubLabel>Dimensions</SubLabel>
        <div className="fg-grid-2">
          <NumberField label="W" value={bounds.width} min={1} disabled={multi} onCommit={(width) => onResize({ width })} />
          <NumberField label="H" value={bounds.height} min={1} disabled={multi} onCommit={(height) => onResize({ height })} />
        </div>
      </Section>

      <Section title="Appearance">
        <div className="fg-grid-2 fg-grid-2--labeled">
          <div>
            <SubLabel>Opacity</SubLabel>
            <NumberField label={Icons.opacity} value={selection.opacity} suffix="%" min={0} max={100} onCommit={onOpacity} />
          </div>
          <div>
            <SubLabel>Corner radius</SubLabel>
            <NumberField
              label={Icons.radius}
              value={selection.cornerRadius ?? 0}
              min={0}
              disabled={selection.cornerRadius === null}
              title={selection.cornerRadius === null ? "Only rectangles have corners" : undefined}
              onCommit={onCornerRadius}
            />
          </div>
        </div>
      </Section>

      <Section
        title="Fill"
        action={!hasFill ? <IconButton icon={Icons.plus} title="Add fill" onClick={() => onFill("#3a4a5a")} /> : undefined}
      >
        {hasFill ? <ColorRow color={selection.fill} onChange={onFill} onRemove={() => onFill("transparent")} /> : null}
      </Section>

      <Section
        title="Stroke"
        action={!hasStroke ? <IconButton icon={Icons.plus} title="Add stroke" onClick={() => onStroke({ color: "#ffffff" })} /> : undefined}
      >
        {hasStroke ? (
          <>
            <ColorRow color={selection.stroke} onChange={(color) => onStroke({ color })} onRemove={() => onStroke({ color: "transparent" })} />
            <div className="fg-grid-2">
              <NumberField label={Icons.strokeWeight} value={selection.strokeWidth} min={0.5} max={40} onCommit={(width) => onStroke({ width })} />
              <select
                className="fg-select fg-select--full"
                value={selection.strokeStyle}
                onChange={(e) => onStroke({ style: e.target.value as StrokeStyle })}
              >
                <option value="solid">Solid</option>
                <option value="dashed">Dashed</option>
                <option value="dotted">Dotted</option>
              </select>
            </div>
          </>
        ) : null}
      </Section>

      <Section
        title="Effects"
        action={!selection.shadow ? <IconButton icon={Icons.plus} title="Add drop shadow" onClick={() => onShadow(true)} /> : undefined}
      >
        {selection.shadow ? (
          <div className="fg-paint-row">
            <div className="fg-paint">
              <span className="fg-effect-icon">{Icons.shadow}</span>
              <span className="fg-effect-name">Drop shadow</span>
            </div>
            <IconButton icon={Icons.minus} title="Remove" onClick={() => onShadow(false)} />
          </div>
        ) : null}
      </Section>

      <ExportSection name={selection.label} onExport={onExport} />
    </>
  );
}
