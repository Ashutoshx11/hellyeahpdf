/**
 * Autosave: the open project is kept in this browser's IndexedDB (the edit as data, each recording and image as a
 * Blob), so a reload or a crash brings it back. Nothing leaves the device. "Keep files after reload" switches it off.
 */

import { createProjectStore } from "@/lib/projects/blob-store"

import { parseDocument } from "../model/parse"
import { assetIds } from "../model/project"

export const autosave = createProjectStore({ name: "hell-yeah-screen-recorder", parse: parseDocument, assetIds })
