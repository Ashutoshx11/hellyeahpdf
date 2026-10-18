import type { TextElement } from "./types";

/** Space between a sticky note's edge and its text. */
export const NOTE_PADDING = 14;
export const NOTE_MIN_WIDTH = 180;
export const NOTE_MIN_HEIGHT = 120;
/** Size of the folded bottom-right corner. */
export const NOTE_FOLD = 18;
export const NOTE_INK = "#1e1e1e";
export const NOTE_COLORS = ["#fff3bf", "#ffd8a8", "#ffc9c9", "#d3f9d8", "#d0ebff", "#e5dbff"];

/** The text block inside a sticky note, as a plain text element. */
export function noteText(note: TextElement): TextElement {
  return {
    ...note,
    note: undefined,
    x: note.x + NOTE_PADDING,
    y: note.y + NOTE_PADDING,
    width: Math.max(0, note.width - NOTE_PADDING * 2),
    height: Math.max(0, note.height - NOTE_PADDING * 2),
  };
}

/** Outline of a note with its folded corner, and the fold triangle, as point lists. */
export function noteShape({ x, y, width: w, height: h }: TextElement) {
  const fold = Math.min(NOTE_FOLD, w / 3, h / 3);
  return {
    outline: [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h - fold },
      { x: x + w - fold, y: y + h },
      { x, y: y + h },
    ],
    fold: [
      { x: x + w, y: y + h - fold },
      { x: x + w - fold, y: y + h - fold },
      { x: x + w - fold, y: y + h },
    ],
  };
}
