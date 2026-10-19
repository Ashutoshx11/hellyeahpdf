"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { POPULAR_GOOGLE_FONTS, isFontFile, loadFontFile, loadGoogleFont, type FontOption } from "./fonts";

interface FontPickerProps {
  value: string;
  fonts: FontOption[];
  onChange: (family: string) => void;
  onAddFont: (font: FontOption & { bytes?: ArrayBuffer }) => void;
  onClose: () => void;
}

/** Excalidraw-style "more fonts" popover: installed fonts, Google Fonts by name, and uploads. */
export default function FontPicker({ value, fonts, onChange, onAddFont, onClose }: FontPickerProps) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const q = query.trim().toLowerCase();
  const installed = useMemo(() => fonts.filter((f) => f.label.toLowerCase().includes(q)), [fonts, q]);
  const installedLabels = new Set(fonts.map((f) => f.label.toLowerCase()));
  const google = POPULAR_GOOGLE_FONTS.filter((name) => name.toLowerCase().includes(q) && !installedLabels.has(name.toLowerCase()));
  const exact = q.length > 1 && !installedLabels.has(q) && !POPULAR_GOOGLE_FONTS.some((n) => n.toLowerCase() === q);

  const pickGoogle = async (name: string) => {
    setLoading(name);
    try {
      const font = await loadGoogleFont(name);
      onAddFont(font);
      onChange(font.family);
      onClose();
    } catch (error) {
      toast.error(`Couldn't load ${name}`, { description: error instanceof Error ? error.message : undefined });
    } finally {
      setLoading(null);
    }
  };

  const upload = async (file: File) => {
    if (!isFontFile(file)) {
      toast.error("That isn't a font file", { description: "Upload a TTF, OTF, WOFF or WOFF2 file." });
      return;
    }
    try {
      const font = await loadFontFile(file);
      onAddFont(font);
      onChange(font.family);
      toast.success(`Added ${font.label}`, { description: "Make sure the font's license allows embedding in documents." });
      onClose();
    } catch {
      toast.error(`Couldn't read ${file.name}`);
    }
  };

  return (
    <div className="font-picker Island" ref={ref} onWheel={(e) => e.stopPropagation()}>
      <input
        className="font-picker__search"
        placeholder="Search or type any Google Font"
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && query.trim()) {
            const match = installed[0];
            if (match && match.label.toLowerCase() === q) {
              onChange(match.family);
              onClose();
            } else {
              void pickGoogle(query.trim());
            }
          }
        }}
      />
      <div className="font-picker__list">
        {installed.length > 0 && <div className="font-picker__group">In this file</div>}
        {installed.map((font) => (
          <button
            key={font.family}
            className={`font-picker__item ${font.family === value ? "font-picker__item--selected" : ""}`}
            style={{ fontFamily: font.family }}
            onClick={() => {
              onChange(font.family);
              onClose();
            }}
          >
            {font.label}
            {font.source !== "builtin" && <span className="font-picker__tag">{font.source === "google" ? "Google" : "Uploaded"}</span>}
          </button>
        ))}
        {(google.length > 0 || exact) && <div className="font-picker__group">Google Fonts</div>}
        {exact && (
          <button className="font-picker__item" onClick={() => void pickGoogle(query.trim())} disabled={loading !== null}>
            Load “{query.trim()}”
            {loading === query.trim() && <span className="font-picker__tag">Loading…</span>}
          </button>
        )}
        {google.map((name) => (
          <button key={name} className="font-picker__item" onClick={() => void pickGoogle(name)} disabled={loading !== null}>
            {name}
            {loading === name && <span className="font-picker__tag">Loading…</span>}
          </button>
        ))}
      </div>
      <button className="font-picker__upload" onClick={() => uploadRef.current?.click()}>
        Upload a font (TTF, OTF, WOFF)…
      </button>
      <input
        ref={uploadRef}
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload(file);
        }}
      />
    </div>
  );
}
