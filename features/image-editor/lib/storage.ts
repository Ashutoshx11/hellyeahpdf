/**
 * Autosave: the open design is kept in this browser's IndexedDB (the document as data, each image as a Blob),
 * so a reload or a crash brings it back. Nothing leaves the device. "Keep files after reload" in the app's
 * settings switches this off and deletes what was kept. The store itself is shared (lib/projects/blob-store).
 */

import { createProjectStore } from "@/lib/projects/blob-store"

import type { EditorDocument } from "../model/document"
import { parseDocument, usedAssets } from "../model/project"

const store = createProjectStore<EditorDocument>({ name: "hell-yeah-image-editor", parse: parseDocument, assetIds: usedAssets })

/** The kept design and its images, or null when there is none (or it can't be read). */
export const loadSaved = store.load

/** Saves the design. Images already stored aren't written again; ones no longer used are deleted. */
export const save = store.save

/** Forgets the kept design (a new design replaces it; switching "keep files" off clears it). */
export const clearSaved = store.clear
