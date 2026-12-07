/**
 * Autosave: the board is kept in this browser's IndexedDB, so a reload or a crash brings it back. Nothing leaves the
 * device. "Keep files after reload" in the app's settings switches this off and deletes what was kept.
 */

import { createProjectStore } from "@/lib/projects/blob-store"

import { boardToSave, readBoardFile, type Board } from "../model/board"

type Saved = ReturnType<typeof boardToSave>

const store = createProjectStore<Saved>({
  name: "hell-yeah-whiteboard",
  parse: (raw) => {
    readBoardFile(raw)
    return raw as Saved
  },
  assetIds: () => [],
})

export async function loadBoard(): Promise<Board | null> {
  const saved = await store.load()
  return saved ? readBoardFile(saved.doc) : null
}

export function saveBoard(board: Board) {
  return store.save(boardToSave(board), new Map())
}

export const clearBoard = store.clear
