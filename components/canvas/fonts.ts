export type FontSource = "builtin" | "google" | "custom";

export interface FontOption {
  /** CSS font-family value, ready to drop into `ctx.font`. */
  family: string;
  label: string;
  source: FontSource;
}

export const SANS_FAMILY = "Inter, 'Segoe UI', system-ui, sans-serif";
export const SERIF_FAMILY = "Georgia, 'Times New Roman', serif";
export const MONO_FAMILY = "'Cascadia Code', Consolas, 'Courier New', monospace";

export function builtinFonts(handFamily: string): FontOption[] {
  return [
    { family: handFamily, label: "Hand-drawn", source: "builtin" },
    { family: SANS_FAMILY, label: "Normal", source: "builtin" },
    { family: SERIF_FAMILY, label: "Serif", source: "builtin" },
    { family: MONO_FAMILY, label: "Code", source: "builtin" },
  ];
}

/** A short list to browse; any other Google Fonts family can be loaded by typing its name. */
export const POPULAR_GOOGLE_FONTS = [
  "Roboto",
  "Open Sans",
  "Lato",
  "Montserrat",
  "Poppins",
  "Inter",
  "Source Sans 3",
  "Nunito",
  "Raleway",
  "Work Sans",
  "DM Sans",
  "Merriweather",
  "Playfair Display",
  "Lora",
  "EB Garamond",
  "Libre Baskerville",
  "Crimson Text",
  "PT Serif",
  "Roboto Mono",
  "JetBrains Mono",
  "Fira Code",
  "Space Grotesk",
  "Bebas Neue",
  "Oswald",
  "Dancing Script",
  "Pacifico",
  "Great Vibes",
  "Satisfy",
  "Kalam",
  "Patrick Hand",
  "Indie Flower",
  "Shadows Into Light",
  "Noto Sans",
  "Noto Serif",
  "Noto Sans Devanagari",
  "Noto Sans JP",
];

const quote = (name: string) => `'${name.replace(/'/g, "\\'")}'`;

const loadedGoogle = new Map<string, Promise<FontOption>>();

/** Loads a Google Fonts family through the CSS API (no API key needed) and resolves once it can render. */
export function loadGoogleFont(name: string): Promise<FontOption> {
  const clean = name.trim().replace(/\s+/g, " ");
  const key = clean.toLowerCase();
  const existing = loadedGoogle.get(key);
  if (existing) return existing;

  const promise = new Promise<FontOption>((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(clean).replace(/%20/g, "+")}:wght@400;700&display=swap`;
    link.onload = async () => {
      try {
        const faces = await document.fonts.load(`400 20px ${quote(clean)}`);
        if (faces.length === 0) throw new Error("No usable font files");
        resolve({ family: `${quote(clean)}, ${SANS_FAMILY}`, label: clean, source: "google" });
      } catch (error) {
        reject(error);
      }
    };
    link.onerror = () => {
      link.remove();
      reject(new Error(`"${clean}" isn't on Google Fonts`));
    };
    document.head.appendChild(link);
  });
  loadedGoogle.set(key, promise);
  promise.catch(() => loadedGoogle.delete(key));
  return promise;
}

export const isFontFile = (file: File) => /\.(ttf|otf|woff2?)$/i.test(file.name);

/** Registers an uploaded font file with the document. Returns the option plus the raw bytes (kept for export and saving). */
export async function loadFontFile(file: File): Promise<FontOption & { bytes: ArrayBuffer }> {
  const name = file.name.replace(/\.(ttf|otf|woff2?)$/i, "").replace(/[-_]+/g, " ").trim() || "Custom font";
  return loadFontBytes(name, await file.arrayBuffer());
}

export async function loadFontBytes(name: string, bytes: ArrayBuffer): Promise<FontOption & { bytes: ArrayBuffer }> {
  const face = new FontFace(name, bytes.slice(0));
  await face.load();
  document.fonts.add(face);
  return { family: `${quote(name)}, ${SANS_FAMILY}`, label: name, source: "custom", bytes };
}

const measureCanvas = typeof document !== "undefined" ? document.createElement("canvas") : null;

export const LINE_HEIGHT = 1.25;

/** Size of a block of text as the canvas renderer draws it. */
export function measureText(text: string, fontSize: number, fontFamily: string) {
  const ctx = measureCanvas?.getContext("2d");
  const lines = text.split("\n");
  if (!ctx) return { width: fontSize * 0.6 * Math.max(...lines.map((l) => l.length)), height: lines.length * fontSize * LINE_HEIGHT };
  ctx.font = `${fontSize}px ${fontFamily}`;
  const width = Math.max(...lines.map((line) => ctx.measureText(line).width), fontSize * 0.3);
  return { width, height: lines.length * fontSize * LINE_HEIGHT };
}
