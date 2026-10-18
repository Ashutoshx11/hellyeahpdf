import JSZip from "jszip";
import type { FontOption } from "./fonts";
import type { PdfFrame } from "./pdf/scene";
import type { CanvasElement } from "./types";

export interface SavedScene {
  version: 1;
  frames: PdfFrame[];
  elements: CanvasElement[];
  canvasBgColor: string;
  /** Non-built-in fonts used in the file; Google ones reload by name, custom ones come from assets. */
  fonts: FontOption[];
}

export type StoredAsset =
  | { kind: "pdf"; bytes: ArrayBuffer }
  | { kind: "image"; bytes: ArrayBuffer; mime: string }
  | { kind: "font"; bytes: ArrayBuffer; family: string; label: string };

const DB_NAME = "hellyeahpdf-editor";
const STORE = "kv";
const SCENE_KEY = "scene";
const ASSET_PREFIX = "asset:";
export const PROJECT_EXTENSION = ".hypdf";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    dbPromise.catch(() => (dbPromise = null));
  }
  return dbPromise;
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = action(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export const assetKeyForFont = (family: string) => `font:${family}`;

/** Asset ids a scene needs: PDF sources, images, and uploaded fonts. */
export function referencedAssets(scene: SavedScene) {
  const ids = new Set<string>();
  for (const frame of scene.frames) {
    for (const page of frame.pages) {
      if (page.content.type === "pdf") ids.add(page.content.sourceId);
      if (page.content.type === "image") ids.add(page.content.imageId);
    }
  }
  for (const element of scene.elements) if (element.type === "image") ids.add(element.imageId);
  for (const font of scene.fonts) if (font.source === "custom") ids.add(assetKeyForFont(font.family));
  return ids;
}

export async function loadWorkspace(): Promise<{ scene: SavedScene; assets: Map<string, StoredAsset> } | null> {
  const scene = await run<SavedScene | undefined>("readonly", (s) => s.get(SCENE_KEY));
  if (!scene || scene.version !== 1) return null;
  const assets = new Map<string, StoredAsset>();
  for (const id of referencedAssets(scene)) {
    const asset = await run<StoredAsset | undefined>("readonly", (s) => s.get(ASSET_PREFIX + id));
    if (asset) assets.set(id, asset);
  }
  return { scene, assets };
}

export async function saveWorkspace(scene: SavedScene, newAssets: Map<string, StoredAsset>) {
  for (const [id, asset] of newAssets) await run("readwrite", (s) => s.put(asset, ASSET_PREFIX + id));
  await run("readwrite", (s) => s.put(scene, SCENE_KEY));
  const keep = referencedAssets(scene);
  const keys = await run<IDBValidKey[]>("readonly", (s) => s.getAllKeys());
  for (const key of keys) {
    if (typeof key === "string" && key.startsWith(ASSET_PREFIX) && !keep.has(key.slice(ASSET_PREFIX.length))) {
      await run("readwrite", (s) => s.delete(key));
    }
  }
}

/** A project file: a zip with scene.json and every asset, so it opens anywhere without the originals. */
export async function exportProject(scene: SavedScene, assets: Map<string, StoredAsset>) {
  const zip = new JSZip();
  const manifest: Record<string, Omit<StoredAsset, "bytes">> = {};
  for (const [id, asset] of assets) {
    const { bytes, ...meta } = asset;
    const path = `assets/${encodeURIComponent(id)}`;
    zip.file(path, bytes);
    manifest[id] = meta;
  }
  zip.file("scene.json", JSON.stringify(scene));
  zip.file("assets.json", JSON.stringify(manifest));
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

export async function importProject(file: Blob): Promise<{ scene: SavedScene; assets: Map<string, StoredAsset> }> {
  const zip = await JSZip.loadAsync(file);
  const sceneFile = zip.file("scene.json");
  const manifestFile = zip.file("assets.json");
  if (!sceneFile || !manifestFile) throw new Error("This isn't a Hell Yeah PDF project file.");
  const scene = JSON.parse(await sceneFile.async("string")) as SavedScene;
  if (scene.version !== 1) throw new Error("This project was saved by a newer version.");
  const manifest = JSON.parse(await manifestFile.async("string")) as Record<string, Omit<StoredAsset, "bytes">>;
  const assets = new Map<string, StoredAsset>();
  for (const [id, meta] of Object.entries(manifest)) {
    const entry = zip.file(`assets/${encodeURIComponent(id)}`);
    if (entry) assets.set(id, { ...meta, bytes: await entry.async("arraybuffer") } as StoredAsset);
  }
  return { scene, assets };
}

export const isProjectFile = (file: File) => file.name.toLowerCase().endsWith(PROJECT_EXTENSION);
