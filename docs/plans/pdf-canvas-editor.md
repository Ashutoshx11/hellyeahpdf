# PDF Canvas Editor — "Figma for PDFs"

Status: plan, nothing built yet
Base: custom whiteboard in `components/canvas/` (branch `p2p-sharing`)

---

## 1. The product in one paragraph

It's the existing Excalidraw-style canvas, with Figma's right sidebar added,
and it runs 100% in the browser. Drop **as many PDFs as you want** into one
workspace, and each becomes a **frame** ("pdf 1", "pdf 2", …) with its pages as
separate cards inside. Drag pages between PDFs, drag one out to start a new PDF,
reorder, rotate, crop, resize, add blank pages, and draw/type/sign on any page
with the Excalidraw tools. The right sidebar shows Position / Layout /
Appearance / Fill / Stroke / Effects / Export for whatever is selected, just like
Figma. One click exports a single PDF, all PDFs as a zip, or pages as PNG/JPG.
Your drawings and fonts are included in the export.

---

## 2. Engine: no PDF → PNG conversion, ever

### Why "convert to PNGs" is the wrong mental model

Converting every page to a PNG up front has four problems:

1. **Slow first load.** Rasterizing 300 pages takes tens of seconds before you see anything.
2. **Memory.** 300 pages × 2 MP × 4 bytes is about 2.4 GB if everything is kept sharp.
3. **Blurry at zoom.** A PNG has a fixed resolution, so zooming to 400% shows mush.
4. **The PDF becomes a dead picture.** You can't click a sentence, move a logo or
   select text, which is the whole point of "Figma for PDF".

Pixels on screen are unavoidable (every canvas, Figma included, ends up as pixels).
What we can avoid is a **conversion step** and **stored images**.

### The approach: a live PDF engine in a Web Worker

The PDF stays a real, editable PDF in the browser for the whole session, loaded
in **PDFium compiled to WebAssembly**. PDFium is Chrome's own PDF engine, and the
package is `@embedpdf/pdfium`: MIT wrapper, Apache-2.0 engine, about 4.4 MB of
WASM. Everything stays client-side and no file is ever uploaded.

```
 Main thread (UI, 60fps)                     PDF worker (PDFium WASM)
 ───────────────────────                     ────────────────────────
 scene store (frames, pages, overlays)       open docs (original bytes, never modified)
 viewport → "need tiles A,B,C @ zoom 2x" ──▶ render only those tiles at that zoom
 draw tiles + overlays on canvas      ◀──── ImageBitmap (zero-copy transfer)
 click on page → "what object is here?" ──▶ page-object hit test (text/image/path)
 Export ──────────────────────────────────▶ assemble output PDF from scene → bytes
```

How each piece works:

- **Instant open.** On load we only read page count and sizes, which takes
  milliseconds even for 500 pages. Frames and page cards appear at once as gray
  placeholders, then fill in.
- **Tiled, zoom-aware rendering (like Google Maps).** The viewport is split into
  ~512px tiles per zoom level (25%, 50%, 100%, 200%, …), and only visible tiles
  get rendered. While a sharper tile is on its way, the next-lower cached tile is
  stretched in its place, so nothing goes blank. Zooming to 3000% stays sharp,
  because only the small visible area is rendered at that resolution.
- **Bounded memory.** An LRU cache of `ImageBitmap` tiles with a cap of
  ~256 MB, flushed when the tab is hidden. Tiles are cache, not data, so they can
  always be regenerated.
- **Original bytes are immutable.** Each imported PDF is stored once, in
  IndexedDB keyed by hash. Page edits (crop, rotate, reorder, move to another
  frame) are **instructions in the scene**, and the renderer applies them as a
  transform matrix and clip. Undo is just an undo of the scene, with no PDF
  rewriting.

### What the live engine adds beyond "show the page"

PDFium can read and write the objects *inside* a page, so the Figma features stop
being fake:

| Feature | PDFium capability |
|---|---|
| **Hover a sentence, logo or line to see its bounding box, Figma-style** | Page object enumeration with bounds and type (text, image, path) |
| **Move, delete or recolor any object in the original PDF** | Object transform, removal, fill/stroke color, then regenerate the page content |
| **Edit existing text** (when the font has the glyphs) | Read/write text on text objects, otherwise replace with a new text object in a chosen font |
| **Replace or extract an embedded image** | Image object read/write |
| **Select text, copy, Ctrl+F across every PDF on the canvas** | Text page character boxes and search |
| **Real fonts in export** | Load TTF/OTF bytes into the document, embedded properly |
| **Export** | Import pages across docs, set crop box and rotation, save a copy |

Object edits are also kept as scene instructions ("object #42 on page 3: translate
by 10,0" or "delete object #17"). They're applied in the worker during render and
export, so undo/redo and collaboration still only deal with the scene.

### Two kinds of content on a page

1. **PDF content.** Rendered by PDFium tiles, editable through object edits.
2. **Overlay content.** Our Excalidraw-style shapes, freedraw, text, signatures and
   highlights, drawn by our own canvas renderer at 60fps (rough.js stays). At
   export they're written into the PDF as real vector paths and text objects, so
   the output stays vector and stays selectable.

The one place we do rasterize is **image adjustments** (exposure, contrast, …).
Those only make sense on pixels, mainly for phone-scanned pages like the ones in
the mock. Any page with adjustments is rasterized at 300 DPI during export, and
the sidebar says so.

### Engines considered

| Engine | Render | Edit page objects | License | Verdict |
|---|---|---|---|---|
| **PDFium WASM** (`@embedpdf/pdfium`) | Excellent (Chrome's engine) | Yes | MIT + Apache-2.0 | **Use this** |
| MuPDF.js | Excellent | Yes, plus redaction | **AGPL** or paid license | Best features, but AGPL forces open-sourcing the site, or paying Artifex |
| pdf.js + pdf-lib | Good | No (pdf-lib can't parse page content) | Apache + MIT | Fallback only, no "click and edit an object" |
| Parse PDF into our own vector scene | Our renderer | Full | n/a | Rewriting a PDF renderer means years of edge cases. No |

`pdf-lib` stays for the existing `/tools/*` pages. The editor doesn't need it.

### Cost of this choice

- **Download size.** About 4.4 MB of WASM (roughly 1.5 MB gzipped). Load it
  only on the editor route, start the download when the user hovers "Open
  editor", and cache it with a service worker.
- **Low-level API.** PDFium's API is C-style with manual memory management.
  Write one small typed wrapper (`lib/pdf-engine/`) and keep the raw calls inside
  it. Evaluate EmbedPDF's higher-level engine package first, and use it if it fits.
- **Text editing limits.** Many PDFs embed only the glyphs they use, so typing a
  new character may not be possible in the original font. The fallback is to swap
  the run to a chosen font, with a clear UI hint.

---

## 3. Document model

```
Sources (imported files)      sourceId (content hash) → bytes in IndexedDB, name, pageCount, page sizes

Scene
├─ Frame (an output PDF)      name, x, y, layout: "vertical" | "horizontal" | "grid", gap, exportPreset
│  ├─ Page                    source: { sourceId, pageIndex } | { imageId } | { blank: size }
│  │  │                       cropBox, rotation (0/90/180/270), targetSize?, adjustments?
│  │  │                       objectEdits: [{ objectId, translate | delete | recolor | setText | replaceImage }]
│  │  ├─ Overlay              existing element types + highlight, image, signature, whiteout, note
│  │  └─ ...                  coordinates are page-local, in PDF points (1/72")
│  └─ Page ...
├─ Frame ...
└─ Loose elements             free canvas doodles, not part of any export
```

Key rules:

- **Frames use auto-layout** (like Figma auto-layout). Pages stack automatically;
  dragging reorders them instead of placing them freely. This is the "organize
  pages" tool, made visual.
- **Annotations belong to a page**, stored in page-local PDF points. Moving,
  rotating or reordering a page carries its annotations with it, and export
  needs no coordinate guessing. Annotations are clipped to the page.
- **Assets are stored once:** original PDF bytes, images and font files live in
  an asset store keyed by hash. Pages refer to them; nothing gets duplicated.

New types extend the current `types.ts` with `frame`, `page`, `image`, plus
`parentId` and `index` on every element.

### Many PDFs in one workspace (a core requirement)

A workspace holds **any number of PDFs side by side**, all client-side. The
plan is built around this:

- **Import many at once.** Drop 10 PDFs, or pick them with Menu → Add PDFs…, and
  get 10 frames laid out left to right with the drop slot after them. Images
  dropped together become one frame with one page per image.
- **Frame ≠ source file.** A frame is an *output* document, and a page is a
  pointer to `{ sourceId, pageIndex }`. So one frame can hold pages from five
  different source PDFs, and one source PDF can feed several frames, with no
  copying anywhere.
- **Cross-PDF operations are just drags:**
  - page from pdf 1 → pdf 2: moves it (Alt-drag copies)
  - page → empty canvas: creates a new PDF with that page
  - frame `⋮` → Merge into…: moves all pages into another frame
  - multi-select pages across different PDFs → "New PDF from selection"
- **One engine, many documents.** The worker holds a map `sourceId → open
  document`. Opening is cheap because it only reads the file structure. Tile
  rendering works across all of them, and the LRU tile cache is shared, so
  memory depends on what's *on screen*, not how many PDFs are loaded.
- **Idle documents get closed.** Sources whose pages are far off-screen get closed
  in the worker after a while and reopened on demand from IndexedDB. Twenty
  100-page PDFs stay manageable that way.
- **Duplicate detection.** Dropping the same file twice reuses the same source
  (keyed by hash) but still creates a new frame.
- **Search spans every PDF:** Find on canvas covers all frames and jumps between
  them.
- **Export:**
  - per PDF: `⋮` menu or the sidebar Export section
  - all: Menu → Export all PDFs gives a `.zip` with one file per frame, named after
    the frame labels
  - optional: "Merge all into one PDF"
- **Autosave** keeps the whole workspace (all sources, all frames, all edits) in
  IndexedDB. Reloading the tab restores everything, without a server.

---

## 4. Screen layout: exactly the two mocks

The canvas is **the existing Excalidraw-style whiteboard, unchanged in look**
(mock 1). Figma's **right sidebar** is added (mock 2). There's no left
panel, no new top bar, and no extra chrome.

```
┌───────────────────────────────────────────────────────────────────────────────────────┐
│ [☰]          [🔒│✋│↖│▢│◇│○│→│—│✎│A│🖼│⌫│⋮]                  [Share] [▣]  ┃ Design        12% │
│               To move canvas, hold Scroll wheel or Space…                ┃ ───────────────── │
│                                                                          ┃ Position          │
│   pdf 1                ⋮      pdf 2                ⋮                      ┃  Alignment ▤▥▦ ▧▨▩│
│  ┌──────────────────────┐   ┌──────────────────────┐   ┌╌╌╌╌╌╌╌╌╌╌╌┐     ┃  X [ 0 ]  Y [ 0 ] │
│  │     ┌──────────┐     │   │     ┌──────────┐     │   ╎ Drag and  ╎     ┃  Rotation [ 0° ]  │
│  │     │  page 1  │     │   │     │  page 1  │     │   ╎ drop here ╎     ┃ Layout            │
│  │     └──────────┘     │   │     └──────────┘     │   └╌╌╌╌╌╌╌╌╌╌╌┘     ┃  W [595] H [842]  │
│  │     ┌──────────┐     │   │     ┌──────────┐     │                     ┃ Appearance        │
│  │     │  page 2  │     │   │     │  blank   │     │                     ┃  Opacity  Radius  │
│  │     └──────────┘     │   │     └──────────┘     │                     ┃ Fill              │
│  └──────────────────────┘   └──────────────────────┘                     ┃  ▣ Page  100% 👁  │
│         (+) Add page               (+) Add page                          ┃ Stroke          + │
│                                    ╱         ╲                           ┃ Effects         + │
│                              (○) blank   (▤) template                    ┃ Export          + │
│                                                                          ┃                   │
│ [− 100% +]                                                         🛡 ? ┃                   │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

### What's kept from mock 1 (Excalidraw)

- **Hamburger menu (top-left), same items:** Open, Save to…, Export…, Live
  collaboration, Command palette, Find on canvas, Help, Reset the canvas,
  Preferences, Theme, Language, Canvas background. The Excalidraw+/GitHub/Discord
  links get swapped for Hell Yeah PDF items. New entries: **Add PDFs…**
  (multi-select) and **Export all PDFs**.
- **Top-center toolbar, same tools:** lock, hand, select, rectangle, diamond,
  ellipse, arrow, line, pen, text, image, eraser, plus a `⋮` overflow (highlight,
  signature, whiteout, sticky note). The hint text underneath stays.
- **Top-right:** `Share` (Phase 7) and the **sidebar toggle `▣`**, which
  opens and closes the Figma-style sidebar. "Try Excalidraw+" is removed.
- **Bottom:** zoom controls on the left, privacy shield and help on the right.

### On-canvas pieces (mock 1)

- **Each PDF is a frame,** with a hand-drawn title label ("pdf 1", "pdf 2") that
  can be renamed by double-clicking it.
- **The `⋮` handle** at each frame's top-right corner drags the whole PDF and opens
  a context menu: Export this PDF, Duplicate, Rename, Merge into…, Delete.
- **Pages inside a frame** stack vertically and centered. Drag to reorder, or drag
  into another frame to move the page across PDFs.
- **`(+) Add page`** sits under each frame and branches into the two choices
  from the mock: **blank white** and a page **template** (lined, grid, or "same
  size as previous").
- **The "Drag and drop here" dashed slot** always sits to the right of the last
  frame. Dropping one or more PDFs or images on it, or anywhere on empty canvas,
  creates new frames there.

### The right sidebar (mock 2, Figma's Design panel)

It uses the same sections in the same order as Figma, with content depending on
the selection:

| Section | Page selected | Frame (whole PDF) selected | Drawing/text selected |
|---|---|---|---|
| **Header** | "Page 2 of pdf 1" plus zoom % | "pdf 1 · 12 pages" plus zoom % | element type |
| **Position** | rotation 0/90/180/270, align to frame | X/Y on canvas, align/distribute frames | X, Y, rotation, align |
| **Layout** | W×H in mm/pt/in, presets (A4, Letter, Fit to content), ⛓ lock ratio | "Make all pages same size", page gap | W, H |
| **Appearance** | opacity, corner radius (display only) | — | opacity, corner radius |
| **Fill** | **Page** row → opens the **adjustments popover** from mock 2 (Exposure, Contrast, Saturation, Temperature, Tint, Highlights, Shadows) + Crop | background behind the pages | fill color |
| **Stroke** | page border (for print) | — | stroke color, width, style, sloppiness |
| **Effects** | shadow (display only) | — | — |
| **Text** (when text is selected) | — | — | font picker (§5), size, weight, line height, align |
| **Export** `+` | add rows like Figma: `[PDF ▾] [1x ▾] [Export]`, or PNG/JPG/SVG per page | same rows for the whole PDF, plus **Export all PDFs** | PNG/SVG of the selection |

With **nothing selected**, the sidebar shows the workspace: a list of every PDF
on the canvas (click to zoom to it), canvas background, and **Export all**.

The current Excalidraw property panel (stroke, background, width, style,
sloppiness, edges, opacity) moves into these Fill/Stroke/Appearance sections,
so there's one place for properties.

### Crop mode (bottom bar from mock 2)

Use Fill → Crop in the sidebar, or press `C` with a page selected. (Double-click
is reserved for object mode, below.) The floating bottom bar from the mock
appears: `Crop`, a zoom slider, aspect presets, reset, `Cancel`, `✓`. Handles change
`cropBox` and the area outside it is dimmed. Cropping is non-destructive and can
be reset at any time. On screen the crop is just a clip on the tiles, and export
sets the PDF crop box. The page is never rasterized for a crop.

### Object mode (the "Figma" part)

Double-clicking *into* a page (or pressing Enter with a page selected) enters
object mode, the way Figma enters a group. Hovering shows the bounding box of
each PDF object (text run, image, vector path), and clicking selects it. The
right sidebar then shows the object's properties: position, color, text content and
font, or a Replace image button. Esc leaves object mode.

---

## 5. Fonts

The goal is that what you see on the canvas is exactly what ends up in the
exported PDF.

1. **Canvas rendering.** Load fonts with the `FontFace` API and redraw once
   `document.fonts` reports them loaded.
2. **PDF embedding.** The same font bytes get loaded into PDFium during export,
   so the output uses the exact font you saw. Check early (Phase 0 spike) whether
   PDFium subsets fonts on save. If it doesn't, subset first with a WASM subsetter
   such as `hb-subset`, so a 20 MB CJK font doesn't end up in every PDF.
3. **Sources:**
   - **Built-in.** A small bundled set (Inter, Caveat for the handwritten look,
     a serif, a mono), so the app works offline.
   - **Google Fonts.** A searchable picker driven by the Google Fonts metadata list,
     cached locally, with preview text rendered in each font.
   - **Upload your own.** Accept TTF/OTF files. Store them in IndexedDB and
     include them in project files.
4. **Gotcha:** PDF embedding needs TTF or OTF, but the Google Fonts CSS API serves
   WOFF2 to browsers. Two ways around it: fetch the TTF URLs from the Google Fonts
   Developer API (needs an API key, which can go through a tiny proxy route), or
   decode WOFF2 in the browser with a WASM decoder. Recommended: Developer API
   via a Next.js route handler that caches the font list.
5. **Licensing.** Google Fonts are OFL or Apache, so embedding them is fine. For
   user-uploaded fonts, show a one-line "make sure you're allowed to embed this
   font" note.

Editing **existing text runs** happens in object mode (§2, §4). Swapping words in
a line works. **Reflowing whole paragraphs** is out of scope: PDFs have no
paragraphs, just glyphs placed at coordinates. For larger rewrites, use
**whiteout + text**: cover the old text and type new text on top.

---

## 6. One-click export

Export works like Figma's: the **Export section at the bottom of the right
sidebar** (`[PDF ▾] [1x ▾] [Export]` rows), plus the frame's `⋮` menu and
Menu → Export… / Export all PDFs. With no extra toolbar button, it acts on the
current selection:

| Selected | Default one-click action | Other options |
|---|---|---|
| One frame (one PDF) | `pdf-1.pdf` | PNG/JPG per page as a zip |
| Several frames, or nothing (Export all) | `workspace.zip` with one PDF per frame | Merge everything into one PDF |
| Pages | Those pages as a PDF | PNG/JPG at 1x/2x/3x or custom DPI |
| Annotation or area | PNG or SVG of the selection | |

**Presets** (picked once per frame, then export is one click):

- **Print:** vector output with 300 DPI rasterization only where needed.
- **Share / Small:** recompress embedded images, downscale scans to 150 DPI.
- **Flatten:** annotations burned into the page so nobody can edit them.
- **Editable:** annotations exported as real PDF annotations where possible
  (highlights, notes, ink), so they still work in Acrobat and Preview.

Export runs in the **PDF worker** with a progress toast:

1. Create an empty output document.
2. For each page in the frame, import it from its original document, then apply
   rotation, crop box and the page's object edits.
3. Write overlays as PDF paths and text objects, with fonts loaded from their bytes.
4. Save → bytes → download. A multi-frame export gets zipped with `jszip`, which
   is already a dependency.

PNG/JPG export renders at the requested DPI through the same tile renderer, with
the overlays composited on top.

---

## 7. Performance plan (needed for 300-page PDFs)

- PDFium runs in a dedicated worker, and the main thread never blocks on PDF
  work. A second worker can be added later for parallel tile rendering.
- **Tiles + zoom levels** (§2): request tiles for the visible area plus one
  ring of prefetch around it. Cancel stale requests when the user pans or zooms
  quickly.
- **Thumbnails first:** a one-tile, low-res render per page right after import,
  so overview zoom is instant.
- **LRU `ImageBitmap` cache** with a memory cap, evicted by distance from the viewport.
- **Two canvas layers:** a page layer that redraws only on zoom/pan or page
  edits, and an annotation/UI layer that redraws while you draw. Today everything
  redraws on every pointer move.
- Hit-testing uses a simple spatial index (grid buckets) once element counts get
  large.

---

## 8. Architecture changes to the existing whiteboard

The current `Whiteboard.tsx` (748 lines, lots of `useState`) doesn't scale to
this. Before adding features:

1. **Store:** move scene and UI state into **zustand + immer**. Immer patches
   provide **undo/redo** almost for free, and are a clean way to bolt on Yjs later.
2. **Split the monolith:** `scene/` (model, commands, selectors), `render/`
   (layers, pdf renderer, rough renderer), `tools/` (one file per tool),
   `ui/` (toolbar, hamburger menu, right sidebar, crop bar), `io/` (import, export, fonts,
   persistence).
3. **Commands, not ad-hoc mutations:** every change (`movePage`, `cropPage`,
   `addAnnotation`, …) is a command. Undo, autosave, collab and keyboard
   shortcuts all hook into the same place.
4. **Persistence:** autosave to IndexedDB (scene JSON plus assets). Open and Save
   use a `.hypdf` project file: a zip of `scene.json`, `assets/` and `fonts/`.
   These make the stubbed Open/Save menu items real.

5. **Engine wrapper:** `lib/pdf-engine/` contains the worker, a typed message
   protocol (`open`, `renderTile`, `hitTestObject`, `listObjects`, `getText`,
   `export`), and the only code allowed to call PDFium directly.

New dependencies: `@embedpdf/pdfium`, `zustand`, `immer`, `idb-keyval` (or similar).
Later: `yjs` and `y-webrtc`.

---

## 9. Phases

Each phase should be something you can actually use, not a stub.

### Spike first (2–3 days, throwaway code)
Prove the engine before building on it. On a test page in Next.js 16 (webpack):
- load PDFium WASM in a worker
- open a 500-page PDF; measure time to page sizes, time per tile, memory
- enumerate page objects; move one, delete one, edit a text run; save; open the
  result in Chrome and Acrobat
- load a Google Font TTF, write text with it, and check whether the saved file
  is subsetted

If anything fails badly, fall back to pdf.js + pdf-lib. That keeps the same
tiled-rendering design but drops object mode.

### Phase 0: Foundations (no visible features)
- zustand store, command layer, undo/redo
- `parentId` scene graph, plus `frame`, `page` and `image` element types
- split `Whiteboard.tsx` and add the two-layer renderer
- IndexedDB autosave

### Phase 1: Import and view (multiple PDFs from day one)
- drop or pick **many PDFs at once**, getting one frame each, laid out left to
  right; dropped images become image pages
- PDFium worker holding many open documents, tiled zoom-aware rendering,
  thumbnails, shared LRU cache, closing idle documents
- "Drag and drop here" slot after the last frame, hand-drawn frame labels, `⋮` handle
- test case: 10 PDFs × 100 pages in one workspace stays smooth

### Phase 2: Page operations across PDFs
- select, multi-select, and reorder pages inside a frame (auto-layout)
- drag pages **between PDFs** (Alt = copy), out to empty canvas (new PDF), and
  "New PDF from selection"
- `(+) Add page` → blank white / template
- rotate, duplicate, delete; frame `⋮` menu (rename, duplicate, merge into…, delete)
- a first version of **export one PDF / export all as zip**, so the loop is useful early

### Phase 3: Right sidebar and crop
- Figma-style sidebar (§4): Position, Layout, Appearance, Fill, Stroke, Effects, Export
- sidebar toggle in the top-right, plus the "nothing selected" workspace view listing all PDFs
- move the existing Excalidraw property panel into it
- crop mode with the floating bottom bar, page size presets, "make all pages same size"
- Fill → Page adjustments popover (Exposure … Shadows), with the "will rasterize" notice

### Phase 4: Annotating pages
- existing tools draw *onto* the page under the cursor, clipped to it
- new tools: highlight, image/stamp, signature (draw, type or upload), whiteout, sticky note
- export overlays as PDF vector paths and text objects

### Phase 5: Fonts
- bundled fonts, Google Fonts picker (with API proxy route), custom upload
- FontFace loading on the canvas, PDFium font embedding (subset if needed) in export

### Phase 5.5: Object mode
- double-click into a page; hover and select PDF objects
- move, delete and recolor objects; edit text runs; replace images
- text selection, copy, and Ctrl+F across all frames

### Phase 6: Export polish
- Export menu, presets, PNG/JPG/SVG output, zip, worker and progress
- editable PDF annotations (optional)

### Phase 7: Collaboration (ties into the `p2p-sharing` branch)
- Yjs doc mirroring the store, y-webrtc to connect peers in `/room/[slug]`
- PDF and font assets sent over a WebRTC data channel in chunks, deduped by hash
- cursors and presence
- realistic caveat: WebRTC still needs a signaling server, and a TURN server for
  some networks

---

## 10. Routes

- `/editor` creates a new project; `/editor/[projectId]` opens a saved one from IndexedDB.
- `/tools/edit-annotate` (currently a placeholder) opens the editor.
- Existing tools (`/tools/merge-pdfs` and the rest) get an "Open in editor" button.
- `/room/[slug]` becomes the same editor with collaboration turned on (Phase 7).

---

## 11. Risks and open questions

- **Memory with huge PDFs or scans:** mitigated by LOD, virtualization and the
  bitmap cap. Needs testing with a 500-page file early (Phase 1).
- **Annotation fidelity on rotated or cropped pages:** keep everything in
  page-local PDF points and convert in one place.
- **WOFF2 vs TTF for fonts:** see §5. Decide in Phase 5.
- **Encrypted or broken PDFs:** PDFium is tolerant (it's Chrome's viewer), but
  password-protected files need a password prompt at import.
- **WASM size and first load:** about 4.4 MB. Lazy-load it, prefetch on intent,
  cache with a service worker. Show the page placeholders while it boots.
- **Object edits on weird PDFs:** some generators put a whole page into a single
  form XObject, or draw text as outlines. Object mode then just shows fewer, bigger
  objects, which is acceptable. Detect this and tell the user.
- **Rough.js look on PDFs:** the "architect" (clean) style should be the default
  inside pages, with sloppy styles available. Otherwise documents look like toys.
