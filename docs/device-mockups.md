# Device Mockups

`/tools/device-mockups` in Product Studio. Puts one to three screenshots in a browser window, laptop, monitor, tablet, phone or plain card, on a wallpaper, gradient, colour, your own image or nothing, and saves a PNG, JPG or WebP (or copies a PNG). Everything is drawn in the browser tab; screenshots are never uploaded.

**Adding screenshots.** Drop them anywhere on the page, paste one with Ctrl + V, or use **Choose screenshots** (the empty stage, the Screenshots section, or Add in the header). Up to three are shown side by side, in the order of the Screenshots list; a browser frame gets an address bar whose text is typed under each screenshot.

**Settings** (remembered between visits): Frame (and Graphite or Silver for devices), Background (Wallpaper is the default; **None**, see-through in PNG and WebP, is the first colour under Colour), Layout (canvas shape, padding, spacing and arrangement for two or more, shadow; corner radius under More), Angle (five presets; the tilt, turn and rotate sliders under Fine-tune) and Export (format, 1x–3x, quality for JPG and WebP).

**Layout and design** (the Screen Recorder's language, after OpenScreen's editor). One header row: the title and a summary, then Add, Clear, Copy and Download; stacked, Add, Copy and Clear move into a More (⋯) menu (`components/media-tools/menu.tsx`). From 840 px of page width (`@4xl`) the preview fills a soft stage beside a 300 px settings column (320 px from `@6xl`); below that the stage is as tall as the mockup needs (up to 60 % of the screen) with the settings under it. Settings are free rows under 13 px section titles on a 4 px spacing scale, 11 px labels, 32 px controls (44 px stacked); choices never wrap their labels. Building blocks: `components/ui.tsx`, styles: `components/device-mockups.module.css`.

**Preview and export** use the same renderer (`lib/render.ts`): the preview draws at the size it's shown times the screen's density, the export at the chosen size. An export waits for the wallpaper's picture rather than its placeholder colour. `tests/browser/device-mockups.spec.ts` checks the exported file against the preview.
