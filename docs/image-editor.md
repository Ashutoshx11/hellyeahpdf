# Image Editor

`/tools/image-editor` in Image Studio. A layer-based editor for images, text and shapes. Everything runs in the browser tab: nothing is uploaded.

## What it does

- **Canvas.** Start from a size preset (1080 × 1080, 1080 × 1350, 1920 × 1080, 1080 × 1920, A4 at 300 DPI), a custom width and height, or an image (the design takes the image's size). Zoom with the buttons (Fit, 100 %, in, out), Ctrl or ⌘ + wheel, a trackpad pinch or a two-finger pinch on touch screens. Pan by dragging empty space, holding Space and dragging, the middle mouse button or the wheel. The background is transparent (shown as a checkerboard) or a solid colour.
- **Layers.** Image, text (font, size, weight, colour, alignment, line height) and shapes (rectangle, ellipse, line, with fill, stroke and corner radius). In the layer list you can reorder by dragging the grip or with Alt + ↑/↓, show or hide, lock, rename (double-click or F2), duplicate and delete. Each layer has an opacity and a blend mode (normal, multiply, screen, overlay, darken, lighten).
- **Transform.** Click to select, drag to move, drag the handles to scale (Shift keeps the aspect ratio), drag the round handle to rotate (Shift snaps to 15°), and flip horizontally or vertically. Moving snaps to the canvas edges and centre (hold Alt to stop it). With the canvas focused, the arrow keys nudge by 1 px (Shift: 10 px), Delete or Backspace removes the selected layer (unless it's locked), Ctrl + D duplicates it, Enter edits a text layer's text and Escape deselects.
- **Image adjustments** per image layer: brightness, contrast, saturation, hue, blur and grayscale.
- **Undo and redo** with Ctrl + Z and Ctrl + Shift + Z (or Ctrl + Y), up to 100 steps. A slider drag or a run of arrow-key nudges counts as one step. While you type in a field, Ctrl + Z undoes the typing instead.
- **Export** as PNG, JPG or WebP at 1× or 2×, with a quality setting for JPG and WebP. WebP is offered only where the browser can encode it.
- **Autosave.** The open design is saved to this browser's IndexedDB as you work (database `hell-yeah-image-editor`: the document as data, each image as a Blob), so reloading the page brings it back. The **Keep files after reload** setting turns this off and deletes what was kept.
- **Project files.** **Save project** downloads a `.hyimage` file, and **Open** opens one (see below).

The app's own shortcuts keep working in the editor: Ctrl + K opens search, Ctrl + B toggles the sidebar and Ctrl + Shift + B turns on focus mode.

## How it works

The code is in `features/image-editor/`.

| Part | Files |
| --- | --- |
| Document model: plain, serialisable data and pure operations (add, update, reorder, duplicate, remove) | `model/document.ts` |
| Undo and redo stack, merging bursts of edits (shared with the Video and Podcast editors) | [`lib/editing/history.ts`](../lib/editing/history.ts) |
| Transform maths: layer frames, handles, scaling, rotation, snapping, hit testing, zoom and pan | `model/transform.ts` |
| Text wrapping and the font list | `model/text.ts` |
| Adjustments as canvas filters, plus a pixel fallback | `model/filters.ts` |
| Reading and checking projects, the `.hyimage` format | `model/project.ts` |
| Export sizes, names and limits | `model/export.ts` |
| The renderer (Canvas 2D) | `lib/render.ts` |
| Images, autosave, project files, export, fonts | `lib/assets.ts`, `lib/storage.ts`, `lib/project-file.ts`, `lib/export.ts`, `lib/fonts.ts` (autosave and the ZIP are shared: [`lib/projects/`](../lib/projects)) |
| State, autosave timing | `hooks/use-editor.ts` |
| Screens and panels | `components/` |

**One renderer.** The canvas on screen and every export call the same `renderDocument` function. On screen, each image is drawn from a copy no bigger than 2048 px on its longest side, so a 4000 × 3000 photo stays smooth to move. Export decodes the original file again and draws at full resolution. Blur is measured in layer pixels and scaled by the drawing scale, so it looks the same at every zoom and in the export. Layers are drawn onto a transparent sheet first, then over the checkerboard, so blend modes mix with the layers below and never with the checkerboard. The browser tests check that exported pixels match the expected colours and the canvas on screen.

**Adjustments** use `ctx.filter` (CSS filter functions in a fixed order: brightness, contrast, saturate, hue-rotate, grayscale, blur). Where a browser accepts `ctx.filter` but ignores it, which older Safari versions did, the same maths runs on the pixels instead (`adjustPixels` and `blurPixels`). The result is cached per image and setting.

**Fonts.** The system sans, serif and monospace fonts. DejaVu Sans and Noto Sans Devanagari, which the site already serves from `public/fonts`. Caveat and Dancing Script, bundled through `@fontsource` in the editor's chunk. Text is drawn only after its font has loaded, so the export never falls back to a different font.

## Project file format (`.hyimage`)

A ZIP archive:

```
project.json        {"format": "hellyeah-image-editor", "version": 1, "document": { ... }}
assets/<assetId>    the original bytes of each image the document uses
```

`document` is an `EditorDocument` (`model/document.ts`):

```jsonc
{
  "version": 1,
  "name": "Summer sale",
  "width": 1080, "height": 1080,                      // pixels, 1–16384
  "background": { "kind": "color", "color": "#ffffff" }, // or { "kind": "transparent" }
  "assets": { "img-…": { "name": "photo.jpg", "type": "image/jpeg", "width": 4000, "height": 3000 } },
  "layers": [                                         // bottom to top
    {
      "id": "layer-…", "name": "photo", "type": "image",
      "visible": true, "locked": false, "opacity": 1, "blend": "normal",
      "x": 140, "y": 210, "width": 800, "height": 600, // box in document pixels
      "rotation": 0, "flipX": false, "flipY": false,  // degrees about the box centre
      "assetId": "img-…",
      "adjustments": { "brightness": 100, "contrast": 100, "saturation": 100, "hue": 0, "blur": 0, "grayscale": 0 }
    },
    { "type": "text", "text": "Hello", "font": "sans", "fontSize": 90, "fontWeight": 700, "color": "#111111", "align": "center", "lineHeight": 1.2, "...": "same box fields" },
    { "type": "shape", "shape": "rect", "fill": "#3b82f6", "stroke": null, "strokeWidth": 4, "radius": 12, "...": "same box fields" }
  ]
}
```

Opening a project checks every field. Numbers are clamped to their ranges, colours must be `#rrggbb`, unknown fields are dropped, and an image type must be PNG, JPEG, WebP, GIF, BMP or AVIF. A file with a different `format` or a newer `version`, a damaged layer, or a missing image is refused with a message, so the editor never opens half a design. The same check runs on what autosave restores.

## Tests

- `npm test` runs `tests/features/image-editor/model.test.ts`: layer operations, reordering, undo and redo, transform maths, snapping, view maths, text wrapping, adjustments, export sizes, project round trips and rejecting damaged projects.
- `tests/browser/image-editor.spec.ts` (Playwright) checks three things:
  - A design built from a generated image, text and shapes can be reordered (by drag and by keyboard), hidden, faded and blended, then undone and redone. The PNG (1× and 2×), JPG and WebP exports are checked pixel by pixel against the expected colours and the canvas on screen. A reload restores the design from autosave.
  - Starting from an image works, and layers can be moved, scaled with Shift and nudged. Delete only acts on the canvas, never in a text field. A `.hyimage` file saves and reopens, and a broken one is refused. Ctrl + K still opens search.
  - With 20 layers over a 4000 × 3000 photo, dragging has no frame longer than 250 ms. Grayscale looks the same on screen and in the full-size export.

## Known limits

- Text is edited in the side panel. Double-clicking a text layer or pressing Enter jumps to that field. There is no typing directly on the canvas.
- One layer is selected at a time. There is no multi-select, grouping, alignment between layers or marquee selection.
- Layers can't be cropped or masked, and there are no brushes, erasers or filters beyond the six adjustments.
- Lines are straight segments. To change their angle, rotate them.
- Only the six blend modes above are offered.
- Autosave keeps one design (the one that's open). Use project files to keep several.
- Very large exports can fail where the browser limits canvas size, for example Safari at about 16.7 million pixels. The editor refuses sizes over 16,384 px a side or 120 million pixels, and reports other failures.
- SVG, HEIC and TIFF images aren't accepted.
