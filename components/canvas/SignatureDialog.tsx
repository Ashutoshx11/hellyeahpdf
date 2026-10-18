"use client";

import { useEffect, useRef, useState } from "react";
import { loadGoogleFont } from "./fonts";

const SAVED_KEY = "hellyeahpdf/signature";
const SCRIPT_FONTS = ["Dancing Script", "Great Vibes", "Homemade Apple"];
const INKS = [
  { label: "Black", color: "#1e1e1e" },
  { label: "Blue", color: "#1c3faa" },
];

type Tab = "draw" | "type" | "saved";
type Stroke = { x: number; y: number }[];

interface SignatureDialogProps {
  onClose: () => void;
  /** A tightly cropped, transparent PNG of the signature. */
  onInsert: (png: Blob) => void;
}

function readSaved() {
  try {
    return localStorage.getItem(SAVED_KEY);
  } catch {
    return null;
  }
}

/** Renders strokes into a canvas cropped to their bounds. */
function strokesToPng(strokes: Stroke[], color: string, width: number): Promise<Blob | null> {
  const points = strokes.flat();
  if (points.length === 0) return Promise.resolve(null);
  const pad = width * 2;
  const minX = Math.min(...points.map((p) => p.x)) - pad;
  const minY = Math.min(...points.map((p) => p.y)) - pad;
  const maxX = Math.max(...points.map((p) => p.x)) + pad;
  const maxY = Math.max(...points.map((p) => p.y)) + pad;
  const k = 3;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((maxX - minX) * k);
  canvas.height = Math.ceil((maxY - minY) * k);
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.scale(k, k);
  ctx.translate(-minX, -minY);
  drawStrokes(ctx, strokes, color, width);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], color: string, width: number) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const stroke of strokes) {
    if (stroke.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke[0].x, stroke[0].y, width / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    // Midpoint quadratic curves smooth out pointer jitter.
    ctx.beginPath();
    ctx.moveTo(stroke[0].x, stroke[0].y);
    for (let i = 1; i < stroke.length - 1; i++) {
      const mid = { x: (stroke[i].x + stroke[i + 1].x) / 2, y: (stroke[i].y + stroke[i + 1].y) / 2 };
      ctx.quadraticCurveTo(stroke[i].x, stroke[i].y, mid.x, mid.y);
    }
    const last = stroke[stroke.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }
}

function textToPng(text: string, font: string, color: string): Promise<Blob | null> {
  const size = 96;
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) return Promise.resolve(null);
  measure.font = `${size}px "${font}"`;
  const metrics = measure.measureText(text);
  const pad = size * 0.3;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(metrics.width + pad * 2);
  canvas.height = Math.ceil(size * 1.6);
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.font = `${size}px "${font}"`;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text, pad, canvas.height / 2);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

export default function SignatureDialog({ onClose, onInsert }: SignatureDialogProps) {
  const [saved, setSaved] = useState<string | null>(readSaved);
  const [tab, setTab] = useState<Tab>(() => (readSaved() ? "saved" : "draw"));
  const [ink, setInk] = useState(INKS[0].color);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [typed, setTyped] = useState("");
  const [font, setFont] = useState(SCRIPT_FONTS[0]);
  const [remember, setRemember] = useState(true);
  const [, setFontsReady] = useState(0);
  const padRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    SCRIPT_FONTS.forEach((name) => void loadGoogleFont(name).then(() => setFontsReady((n) => n + 1)).catch(() => {}));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const canvas = padRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    drawStrokes(ctx, strokes, ink, 2.5);
  }, [strokes, ink, tab]);

  const padPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const insert = async () => {
    let png: Blob | null = null;
    if (tab === "draw") png = await strokesToPng(strokes, ink, 2.5);
    else if (tab === "type" && typed.trim()) png = await textToPng(typed.trim(), font, ink);
    else if (tab === "saved" && saved) png = await (await fetch(saved)).blob();
    if (!png) return;
    if (remember && tab !== "saved") {
      const url = await blobToDataUrl(png);
      try {
        localStorage.setItem(SAVED_KEY, url);
        setSaved(url);
      } catch {
        // Storage full or disabled: the signature still gets inserted.
      }
    }
    onInsert(png);
  };

  const canInsert = tab === "draw" ? strokes.length > 0 : tab === "type" ? typed.trim().length > 0 : !!saved;

  return (
    <div className="signature-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="signature-dialog Island" role="dialog" aria-label="Add signature">
        <div className="signature-dialog__header">
          <h2>Signature</h2>
          <div className="signature-tabs">
            {saved && (
              <button className={tab === "saved" ? "is-active" : ""} onClick={() => setTab("saved")}>
                Saved
              </button>
            )}
            <button className={tab === "draw" ? "is-active" : ""} onClick={() => setTab("draw")}>
              Draw
            </button>
            <button className={tab === "type" ? "is-active" : ""} onClick={() => setTab("type")}>
              Type
            </button>
          </div>
        </div>

        {tab === "saved" && saved && (
          <div className="signature-saved">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL, not an optimizable asset */}
            <img src={saved} alt="Saved signature" />
            <button
              className="signature-link"
              onClick={() => {
                localStorage.removeItem(SAVED_KEY);
                setSaved(null);
                setTab("draw");
              }}
            >
              Forget saved signature
            </button>
          </div>
        )}

        {tab === "draw" && (
          <div className="signature-pad-wrap">
            <canvas
              ref={padRef}
              className="signature-pad"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                drawingRef.current = true;
                const point = padPoint(e);
                setStrokes((prev) => [...prev, [point]]);
              }}
              onPointerMove={(e) => {
                if (!drawingRef.current) return;
                const point = padPoint(e);
                setStrokes((prev) => [...prev.slice(0, -1), [...prev[prev.length - 1], point]]);
              }}
              onPointerUp={() => (drawingRef.current = false)}
              onPointerCancel={() => (drawingRef.current = false)}
            />
            <div className="signature-pad__line" />
            {strokes.length === 0 && <span className="signature-pad__hint">Sign here</span>}
            {strokes.length > 0 && (
              <button className="signature-link signature-pad__clear" onClick={() => setStrokes([])}>
                Clear
              </button>
            )}
          </div>
        )}

        {tab === "type" && (
          <div className="signature-type">
            <input
              className="signature-input"
              autoFocus
              placeholder="Type your name"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
            <div className="signature-fonts">
              {SCRIPT_FONTS.map((name) => (
                <button
                  key={name}
                  className={`signature-font ${font === name ? "is-active" : ""}`}
                  style={{ fontFamily: `"${name}", cursive`, color: ink }}
                  onClick={() => setFont(name)}
                >
                  {typed.trim() || "Your name"}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="signature-dialog__footer">
          {tab !== "saved" ? (
            <div className="signature-inks">
              {INKS.map(({ label, color }) => (
                <button
                  key={color}
                  className={`signature-ink ${ink === color ? "is-active" : ""}`}
                  style={{ background: color }}
                  title={label}
                  aria-label={`${label} ink`}
                  onClick={() => setInk(color)}
                />
              ))}
              <label className="signature-remember">
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                Remember on this device
              </label>
            </div>
          ) : (
            <span />
          )}
          <div className="signature-actions">
            <button className="signature-btn" onClick={onClose}>
              Cancel
            </button>
            <button className="signature-btn signature-btn--primary" disabled={!canInsert} onClick={() => void insert()}>
              Insert
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
