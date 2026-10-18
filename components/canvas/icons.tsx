"use client";

import React from "react";

// Icon component factory
interface IconProps extends React.SVGProps<SVGSVGElement> {
  size?: number;
}

const createIcon = (path: React.ReactNode, viewBox = "0 0 24 24") => {
  return function Icon({ size = 24, ...props }: IconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox={viewBox}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        {...props}
      >
        {path}
      </svg>
    );
  };
};

// Selection/pointer icon
export const SelectionIcon = createIcon(
  <>
    <path d="M6 6l4.153 11.793a0.365 .365 0 0 0 .331 .207a0.366 .366 0 0 0 .332 -.207l2.184 -4.793l4.787 -1.994a0.355 .355 0 0 0 .213 -.323a0.355 .355 0 0 0 -.213 -.323l-11.787 -4.36z" />
    <path d="M13.5 13.5l4.5 4.5" />
  </>
);

// Hand/pan icon
export const HandIcon = createIcon(
  <>
    <path d="M8 13v-7.5a1.5 1.5 0 0 1 3 0v6.5" />
    <path d="M11 5.5v-2a1.5 1.5 0 1 1 3 0v8.5" />
    <path d="M14 5.5a1.5 1.5 0 0 1 3 0v6.5" />
    <path d="M17 7.5a1.5 1.5 0 0 1 3 0v8.5a6 6 0 0 1 -6 6h-2h.208a6 6 0 0 1 -5.012 -2.7a69.74 69.74 0 0 1 -.196 -.3c-.312 -.479 -1.407 -2.388 -3.286 -5.728a1.5 1.5 0 0 1 .536 -2.022a1.867 1.867 0 0 1 2.28 .28l1.47 1.47" />
  </>
);

// Rectangle icon
export const RectangleIcon = createIcon(
  <rect x="4" y="4" width="16" height="16" rx="2" />
);

// Diamond icon
export const DiamondIcon = createIcon(
  <path d="M10.5 20.4l-6.9 -6.9c-.781 -.781 -.781 -2.219 0 -3l6.9 -6.9c.781 -.781 2.219 -.781 3 0l6.9 6.9c.781 .781 .781 2.219 0 3l-6.9 6.9c-.781 .781 -2.219 .781 -3 0z" />
);

// Ellipse/circle icon
export const EllipseIcon = createIcon(
  <circle cx="12" cy="12" r="9" />
);

// Arrow icon
export const ArrowIcon = createIcon(
  <>
    <path d="M5 12h14" />
    <path d="M15 16l4 -4" />
    <path d="M15 8l4 4" />
  </>
);

// Line icon
export const LineIcon = createIcon(
  <path d="M4 20l16 -16" />
);

// Freedraw/pencil icon
export const FreedrawIcon = createIcon(
  <>
    <path d="M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4" />
    <path d="M13.5 6.5l4 4" />
  </>
);

// Text icon
export const TextIcon = createIcon(
  <>
    <path d="M4 20l3 0" />
    <path d="M14 20l7 0" />
    <path d="M6.9 15l6.9 0" />
    <path d="M10.2 6.3l5.8 13.7" />
    <path d="M5 20l6 -16l2 0l7 16" />
  </>
);

// Eraser icon
export const EraserIcon = createIcon(
  <>
    <path d="M19 20h-10.5l-4.21 -4.3a1 1 0 0 1 0 -1.41l10 -10a1 1 0 0 1 1.41 0l5 5a1 1 0 0 1 0 1.41l-9.2 9.3" />
    <path d="M18 13.3l-6.3 -6.3" />
  </>
);

export const HighlighterIcon = createIcon(
  <>
    <path d="M9 19h-4v-4l9.4 -9.4a1.5 1.5 0 0 1 2.1 0l1.9 1.9a1.5 1.5 0 0 1 0 2.1z" />
    <path d="M12.5 7.5l4 4" />
    <path d="M14 21h7" />
  </>
);

export const WhiteoutIcon = createIcon(
  <>
    <rect x="4" y="6" width="16" height="12" rx="1.5" />
    <path d="M8 10h8M8 14h5" strokeDasharray="1.5 2" />
  </>
);

export const NoteIcon = createIcon(
  <>
    <path d="M5 4h14v10l-5 6H5z" />
    <path d="M19 14h-5v6" />
    <path d="M8.5 9h7M8.5 12.5h4" />
  </>
);

// Image icon
export const ImageIcon = createIcon(
  <>
    <path d="M15 8h.01" />
    <path d="M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12z" />
    <path d="M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5" />
    <path d="M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3" />
  </>
);

// Library icon
export const LibraryIcon = createIcon(
  <>
    <path d="M3 19a9 9 0 0 1 9 0a9 9 0 0 1 9 0" />
    <path d="M3 6a9 9 0 0 1 9 0a9 9 0 0 1 9 0" />
    <path d="M3 6l0 13" />
    <path d="M12 6l0 13" />
    <path d="M21 6l0 13" />
  </>
);

// Plus icon
export const PlusIcon = createIcon(
  <>
    <path d="M12 5l0 14" />
    <path d="M5 12l14 0" />
  </>
);

// Minus icon
export const MinusIcon = createIcon(
  <path d="M5 12l14 0" />
);

// Menu/hamburger icon
export const MenuIcon = createIcon(
  <>
    <path d="M4 6l16 0" />
    <path d="M4 12l16 0" />
    <path d="M4 18l16 0" />
  </>
);

// Help/question icon
export const HelpIcon = createIcon(
  <>
    <path d="M12 16v.01" />
    <path d="M12 13a2 2 0 0 0 .914 -3.782a1.98 1.98 0 0 0 -2.414 .483" />
    <circle cx="12" cy="12" r="9" />
  </>
);

// Lock icon
export const LockIcon = createIcon(
  <>
    <path d="M5 13a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-6z" />
    <path d="M11 16a1 1 0 1 0 2 0a1 1 0 0 0 -2 0" />
    <path d="M8 11v-4a4 4 0 1 1 8 0v4" />
  </>
);

// Unlock icon
export const UnlockIcon = createIcon(
  <>
    <path d="M5 13a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-6z" />
    <path d="M11 16a1 1 0 1 0 2 0a1 1 0 0 0 -2 0" />
    <path d="M8 11v-4a4 4 0 1 1 8 0" />
  </>
);

// Undo icon
export const UndoIcon = createIcon(
  <>
    <path d="M9 14l-4 -4l4 -4" />
    <path d="M5 10h11a4 4 0 1 1 0 8h-1" />
  </>
);

// Redo icon
export const RedoIcon = createIcon(
  <>
    <path d="M15 14l4 -4l-4 -4" />
    <path d="M19 10h-11a4 4 0 1 0 0 8h1" />
  </>
);

// Trash/delete icon
export const TrashIcon = createIcon(
  <>
    <path d="M4 7l16 0" />
    <path d="M10 11l0 6" />
    <path d="M14 11l0 6" />
    <path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12" />
    <path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3" />
  </>
);

// Export icon
export const ExportIcon = createIcon(
  <>
    <path d="M14 3v4a1 1 0 0 0 1 1h4" />
    <path d="M11.5 21h-4.5a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v5m-5 6h7m-3 -3l3 3l-3 3" />
  </>
);

// Sun icon (light mode)
export const SunIcon = createIcon(
  <>
    <path d="M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0" />
    <path d="M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7" />
  </>
);

// Moon icon (dark mode)
export const MoonIcon = createIcon(
  <path d="M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454z" />
);

// Right sidebar toggle
export const SidebarIcon = createIcon(
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M15 4v16" />
  </>
);

// Dots vertical (more options)
export const DotsVerticalIcon = createIcon(
  <>
    <path d="M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
    <path d="M12 19m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
    <path d="M12 5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
  </>
);

// Chevron down
export const ChevronDownIcon = createIcon(
  <path d="M6 9l6 6l6 -6" />
);

// Reset zoom icon
export const ResetZoomIcon = createIcon(
  <>
    <path d="M21 21l-6 -6" />
    <path d="M3.268 12.043a7.017 7.017 0 0 0 6.634 4.957a7.012 7.012 0 0 0 7.043 -6.131a7 7 0 0 0 -5.314 -7.672a7.021 7.021 0 0 0 -8.241 4.403" />
    <path d="M3 4v4h4" />
  </>
);

// Zoom in icon
export const ZoomInIcon = createIcon(
  <>
    <path d="M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0" />
    <path d="M7 10l6 0" />
    <path d="M10 7l0 6" />
    <path d="M21 21l-6 -6" />
  </>
);

// Zoom out icon
export const ZoomOutIcon = createIcon(
  <>
    <path d="M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0" />
    <path d="M7 10l6 0" />
    <path d="M21 21l-6 -6" />
  </>
);
