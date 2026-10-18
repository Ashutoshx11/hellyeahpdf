"use client";

import React, { useEffect } from "react";

const GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: "Tools",
    items: [
      ["Selection", "V"],
      ["Hand (pan)", "H or Space"],
      ["Rectangle", "R"],
      ["Diamond", "D"],
      ["Ellipse", "O"],
      ["Arrow", "A"],
      ["Line", "L"],
      ["Pen", "P"],
      ["Highlighter", "M"],
      ["Whiteout (cover content)", "W"],
      ["Text", "T or double-click"],
      ["Edit selected text", "Enter"],
      ["Finish text", "Esc / Ctrl+Enter"],
      ["Eraser", "E"],
    ],
  },
  {
    title: "Files",
    items: [
      ["Open PDFs, images or a project file", "Ctrl+O"],
      ["Save project file", "Ctrl+S"],
      ["Find text in all PDFs", "Ctrl+F"],
      ["Sticky note", "N"],
      ["Edit a page's text and objects", "Double-click page"],
      ["Insert image onto a page", "I"],
      ["Add signature", "S"],
      ["Paste files from clipboard", "Ctrl+V"],
      ["Add files", "Drop anywhere"],
      ["Add pages to a PDF", "Drop onto it"],
      ["Export selection / everything", "Ctrl+Shift+E"],
    ],
  },
  {
    title: "Pages",
    items: [
      ["Crop while resizing", "Ctrl+drag handle"],
      ["Crop mode", "Enter or double-click"],
      ["Leave crop mode", "Enter / Esc"],
      ["Rotate right", "Shift+R"],
      ["Rotate left", "Shift+Alt+R"],
      ["Move page up / down", "↑ / ↓"],
      ["Reorder or move to another PDF", "Drag page"],
      ["Select parent PDF", "Shift+Enter"],
      ["Select first page", "Enter on a PDF"],
      ["Rename PDF", "Ctrl+R or double-click label"],
    ],
  },
  {
    title: "Edit",
    items: [
      ["Undo", "Ctrl+Z"],
      ["Redo", "Ctrl+Shift+Z / Ctrl+Y"],
      ["Copy / Cut / Paste", "Ctrl+C / X / V"],
      ["Duplicate", "Ctrl+D"],
      ["Delete", "Delete"],
      ["Select all", "Ctrl+A"],
      ["Nudge", "Arrows (Shift = 10)"],
      ["Flip horizontal / vertical", "Shift+H / Shift+V"],
      ["Bring forward / send backward", "Ctrl+] / Ctrl+["],
    ],
  },
  {
    title: "View",
    items: [
      ["Zoom in / out", "Ctrl+= / Ctrl+-"],
      ["Zoom to 100%", "Shift+0"],
      ["Zoom to fit", "Shift+1"],
      ["Zoom to selection", "Shift+2"],
      ["Toggle design panel", "Ctrl+\\"],
      ["Shortcuts", "?"],
    ],
  },
];

export default function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div className="shortcuts-backdrop" onMouseDown={onClose}>
      <div className="shortcuts-dialog Island" role="dialog" aria-label="Keyboard shortcuts" onMouseDown={(e) => e.stopPropagation()}>
        <div className="shortcuts-dialog__header">
          <h2>Keyboard shortcuts</h2>
          <button className="shortcuts-dialog__close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="shortcuts-dialog__grid">
          {GROUPS.map((group) => (
            <section key={group.title} className="shortcuts-group">
              <h3>{group.title}</h3>
              {group.items.map(([label, keys]) => (
                <div key={label} className="shortcuts-row">
                  <span>{label}</span>
                  <kbd>{keys}</kbd>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
