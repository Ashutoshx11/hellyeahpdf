"use client";

import React, { useEffect, useRef, useState } from "react";
import type { StrokeStyle } from "./types";
import "./design-sidebar.css";

export const CANVAS_BG_COLORS = ["#121212", "#1e1e1e", "#2d2d2d", "#3d3d3d", "#ffffff"];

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
      width: number;
      height: number;
      sizeLabel: string;
    };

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
  onFramePosition: (pos: { x?: number; y?: number }) => void;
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
  eyeOff: svg(<><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><path d="M2 14L14 2" /></>),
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

function FrameSections({ info, onFramePosition }: { info: Extract<DocumentInfo, { kind: "frame" }>; onFramePosition: DesignSidebarProps["onFramePosition"] }) {
  return (
    <>
      <div className="fg-layer-title fg-layer-title--stacked">
        <span>{info.name}</span>
        <span className="fg-layer-subtitle">PDF · {info.pageCount} {info.pageCount === 1 ? "page" : "pages"}</span>
      </div>
      <Section title="Position">
        <div className="fg-grid-2">
          <NumberField label="X" value={info.bounds.x} onCommit={(x) => onFramePosition({ x })} />
          <NumberField label="Y" value={info.bounds.y} onCommit={(y) => onFramePosition({ y })} />
        </div>
      </Section>
      <Section title="Layout">
        <SubLabel>Dimensions</SubLabel>
        <div className="fg-grid-2">
          <NumberField label="W" value={info.bounds.width} disabled title="Frames size themselves to their pages" onCommit={() => {}} />
          <NumberField label="H" value={info.bounds.height} disabled title="Frames size themselves to their pages" onCommit={() => {}} />
        </div>
        <p className="fg-hint">Pages stack vertically and the frame hugs them.</p>
      </Section>
    </>
  );
}

function PageSections({ info }: { info: Extract<DocumentInfo, { kind: "page" }> }) {
  return (
    <>
      <div className="fg-layer-title fg-layer-title--stacked">
        <span>Page {info.index + 1}</span>
        <span className="fg-layer-subtitle">
          {info.frameName} · {info.index + 1} of {info.total}
        </span>
      </div>
      <Section title="Layout">
        <SubLabel>Dimensions (pt)</SubLabel>
        <div className="fg-grid-2">
          <NumberField label="W" value={info.width} disabled onCommit={() => {}} />
          <NumberField label="H" value={info.height} disabled onCommit={() => {}} />
        </div>
        <div className="fg-info-row">
          <span className="fg-sublabel">Size</span>
          <span>{info.sizeLabel}</span>
        </div>
      </Section>
    </>
  );
}

function PdfList({ pdfs, onFocusPdf, onOpenPdfs }: Pick<DesignSidebarProps, "pdfs" | "onFocusPdf" | "onOpenPdfs">) {
  return (
    <Section title="PDFs" action={<IconButton icon={Icons.plus} title="Open PDFs" onClick={onOpenPdfs} />}>
      {pdfs.length === 0 ? (
        <p className="fg-empty">No PDFs in this workspace yet. Drop some on the canvas.</p>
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
    </Section>
  );
}

export default function DesignSidebar(props: DesignSidebarProps) {
  const { zoom, onZoom, onShare, selection, documentInfo, canvasBgColor, onCanvasBgChange, onExport } = props;

  let body: React.ReactNode;
  if (selection) {
    body = <SelectionSections {...props} selection={selection} />;
  } else if (documentInfo?.kind === "frame") {
    body = <FrameSections info={documentInfo} onFramePosition={props.onFramePosition} />;
  } else if (documentInfo?.kind === "page") {
    body = <PageSections info={documentInfo} />;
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
              {CANVAS_BG_COLORS.map((color) => (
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
          <PdfList pdfs={props.pdfs} onFocusPdf={props.onFocusPdf} onOpenPdfs={props.onOpenPdfs} />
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
