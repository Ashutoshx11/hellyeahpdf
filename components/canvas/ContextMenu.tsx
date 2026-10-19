"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

export type MenuEntry =
  | "separator"
  | { label: string; shortcut?: string; danger?: boolean; disabled?: boolean; onSelect: () => void }
  | { label: string; submenu: MenuEntry[] };

/** Where a menu opens; `flipWidth` is how far to jump left when it overflows (a submenu flips to the other side of its parent). */
interface Anchor {
  x: number;
  y: number;
  flipWidth?: number;
}

function MenuList({ items, anchor, onClose }: { items: MenuEntry[]; anchor: Anchor; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [openSub, setOpenSub] = useState<{ index: number; anchor: Anchor } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    let left = anchor.x;
    if (left + width > window.innerWidth - 8) left = Math.max(8, anchor.x - width - (anchor.flipWidth ?? 0));
    el.style.left = `${left}px`;
    el.style.top = `${Math.max(8, Math.min(anchor.y, window.innerHeight - 8 - height))}px`;
  }, [anchor]);

  const openSubmenu = (index: number, target: HTMLElement) => {
    const rect = target.getBoundingClientRect();
    setOpenSub({ index, anchor: { x: rect.right + 4, y: rect.top - 4, flipWidth: rect.width + 8 } });
  };

  return (
    <div ref={ref} className="context-menu Island" style={{ left: anchor.x, top: anchor.y }} role="menu">
      {items.map((item, i) => {
        if (item === "separator") return <div key={i} className="context-menu__separator" />;
        if ("submenu" in item) {
          const disabled = item.submenu.length === 0;
          return (
            <div key={i}>
              <button
                className={`context-menu__item ${openSub?.index === i ? "context-menu__item--open" : ""}`}
                role="menuitem"
                aria-haspopup="menu"
                disabled={disabled}
                onMouseEnter={(e) => openSubmenu(i, e.currentTarget)}
                onClick={(e) => openSubmenu(i, e.currentTarget)}
              >
                <span>{item.label}</span>
                <span className="context-menu__chevron">›</span>
              </button>
              {openSub?.index === i && <MenuList items={item.submenu} anchor={openSub.anchor} onClose={onClose} />}
            </div>
          );
        }
        return (
          <button
            key={i}
            className={`context-menu__item ${item.danger ? "context-menu__item--danger" : ""}`}
            role="menuitem"
            disabled={item.disabled}
            onMouseEnter={() => setOpenSub(null)}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            <span>{item.label}</span>
            {item.shortcut && <span className="context-menu__shortcut">{item.shortcut}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Right-click menu at viewport coordinates; closes on outside click, Escape, scroll or window blur.
 * `items` is a builder so entries are created here, against the parent's latest state.
 */
export default function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: () => MenuEntry[]; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [anchor] = useState<Anchor>({ x, y });

  useEffect(() => {
    const onPointer = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("mousedown", onPointer, true);
    window.addEventListener("wheel", onClose, { passive: true });
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", onPointer, true);
      window.removeEventListener("wheel", onClose);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return (
    <div ref={root} onContextMenu={(e) => e.preventDefault()}>
      <MenuList items={items()} anchor={anchor} onClose={onClose} />
    </div>
  );
}
