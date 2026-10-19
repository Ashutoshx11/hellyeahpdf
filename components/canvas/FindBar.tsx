"use client";

import { useEffect, useRef } from "react";
import { PiCaretDown, PiCaretUp, PiMagnifyingGlass, PiX } from "react-icons/pi";

interface FindBarProps {
  query: string;
  onQuery: (query: string) => void;
  /** Number of matches, or null while the search is still running. */
  count: number | null;
  index: number;
  onStep: (delta: 1 | -1) => void;
  onClose: () => void;
  /** Changes whenever Ctrl+F is pressed again, to refocus the field. */
  focusSignal: number;
  /** Text of the current match, offered for copying. */
  onCopy?: () => void;
}

export default function FindBar({ query, onQuery, count, index, onStep, onClose, focusSignal, onCopy }: FindBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSignal]);

  const status = !query.trim() ? "" : count === null ? "Searching…" : count === 0 ? "No results" : `${index + 1} of ${count}`;

  return (
    <div className="find-bar Island" role="search">
      <PiMagnifyingGlass className="find-bar__icon" />
      <input
        ref={inputRef}
        className="find-bar__input"
        placeholder="Find in all PDFs"
        value={query}
        spellCheck={false}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onStep(e.shiftKey ? -1 : 1);
          } else if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
            e.preventDefault();
            inputRef.current?.select();
          } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && onCopy && inputRef.current?.selectionStart === inputRef.current?.selectionEnd) {
            e.preventDefault();
            onCopy();
          }
        }}
      />
      <span className="find-bar__status">{status}</span>
      <button className="find-bar__btn" title="Previous match (Shift+Enter)" disabled={!count} onClick={() => onStep(-1)}>
        <PiCaretUp />
      </button>
      <button className="find-bar__btn" title="Next match (Enter)" disabled={!count} onClick={() => onStep(1)}>
        <PiCaretDown />
      </button>
      <button className="find-bar__btn" title="Close (Esc)" onClick={onClose}>
        <PiX />
      </button>
    </div>
  );
}
