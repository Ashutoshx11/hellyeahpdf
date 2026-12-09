# Video Editor

`/tools/video-editor` in Video Studio. A multitrack timeline editor for video, still images, music and titles. Everything runs in the browser tab: files are decoded, previewed and exported on this device and are never uploaded.

## What it does

- **Media bin.** Import video (MP4, WebM, MOV, MKV), images (PNG, JPEG, WebP, GIF, BMP, AVIF) and audio (MP3, M4A/AAC, WAV, Ogg, WebM/Opus, FLAC) with the Import button, by dropping files on the page, or by dropping them on the timeline. Each file is probed with the media engine (`lib/media`) and shows a thumbnail and its length. Files the browser can't decode are refused with a pointer to Convert Video. Add a file to the timeline with its + button, or drag it onto a track.
- **Timeline.** Video and audio tracks (up to 12). The top video track draws over the ones below it. Move clips by dragging, including onto another track of the same kind. Trim either edge by dragging it. Split at the playhead (S), delete (Delete or Backspace), ripple delete (Shift + Delete: later clips on that track close the gap) and duplicate (Ctrl + D). Moves and trims snap to clip edges, the playhead and 0; hold Alt to drag without snapping. Zoom with − and +, Ctrl + wheel or Fit, and scroll sideways inside the timeline. Click or drag the ruler to move the playhead. Each track can be muted, locked, removed, and (video tracks) hidden.
- **Preview.** The project is drawn on a canvas in real time from `<video>` elements, with the sound mixed through Web Audio. Space plays and pauses. J, K and L shuttle backwards, stop and forwards (press L or J again for 2× and 4×; backwards is silent). ← and → step one frame (Shift: one second). Home and End go to the start and end. When paused, every seek waits for each visible video to land on the exact frame before drawing, so the still preview is frame-accurate.
- **Clip settings** in the side panel: position (x, y, scale, rotation, opacity), crop on each side, speed (0.25× to 4×, pitch kept), volume (0–200 %), fade in and out, the length of stills and titles, and for titles the text, font (sans, serif or mono), bold, size, colour and an optional box with its colour and opacity.
- **Transitions** on a clip that starts exactly where the previous clip on its track ends: **crossfade**, **dip to black** or **zoom through**, 0.1–5 s, never longer than the clips allow. The preview and the export draw them with the same code.
- **Zoom regions** on the Zoom lane above the tracks (toolbar **Zoom**, the lane's **Add**, Z, or double-click the lane): a camera over the pictures that zooms into a target (1.1–4×), eases in and out over set times with a linear, ease, smooth or spring curve, and pans straight from one target to the next when two regions are less than a second apart. Drag a region to move it or its edges to trim it, with snapping. While one is selected and playback is paused, the preview shows the whole frame with the region's view on it: click, drag or use the arrow keys there to aim. Titles stay put. The maths is in `lib/media/model/motion.ts` (easing adapted from OpenScreen, MIT).
- **Keyframes (Motion)** on video and image clips: Ken Burns presets (slow zoom in, zoom out, pan left, pan right) write ordinary keyframes over the clip, which can then be edited, added at the playhead or removed. In the inspector each key is one line (time, scale, x and y) with **Jump to key** and delete; click it to open its fields and easing (one key open at a time). A keyframe adds to the clip's position and multiplies its scale, opacity and volume (each key can set its own opacity and volume, eased like the move; audio clips get volume keys only); keyframes stay on the same source frames when the clip is trimmed or split.
- **Project settings:** name, size (1080p, 720p, vertical 1080 × 1920 or square 1080 × 1080) and frame rate (24, 25, 30 or 60). **Background:** a colour, or one of the desktop wallpapers shared with Screenshot Studio and the Screen Recorder (`lib/graphics/wallpapers.ts`); it shows wherever clips don't cover the frame. The preview and the export draw the same picture, and the export waits for it rather than drawing its placeholder colour.
- **Undo and redo** with Ctrl + Z and Ctrl + Shift + Z (or Ctrl + Y), up to 100 steps. A drag counts as one step.
- **Export** to MP4 (H.264 and AAC) or WebM (VP9 and Opus) at the project size or half of it, at 24, 25, 30 or 60 fps. Progress is shown, and Cancel stops the worker at once. The file name comes from the project name, and the download goes into Recent files like every other tool's output.
- **Autosave.** The open project is saved to this browser's IndexedDB half a second after each change (database `hell-yeah-video-editor`: the project as data in store `project`, each imported file as a Blob in store `media`), so reloading the page brings it back. When **Keep files after reload** is off, nothing is kept and what was kept is deleted.
- **Project files.** **Save project** downloads a `.hyvideo` file with the media inside it, and **Open** opens one (see below).

**Shortcuts.** T adds a title and Z a zoom region at the playhead; the rest are above. **Keyboard shortcuts** (the keyboard button in the header, the More menu when stacked, or ?) lists them all. Keyboard shortcuts are ignored while you type in a field, so Delete or Space in a title's text never touches the timeline. The app's own shortcuts keep working in the editor: Ctrl + K opens search, Ctrl + B toggles the sidebar and Ctrl + Shift + B turns on focus mode.

**Layout.** From 840 px of editor width (`@4xl`; the app's rem is 15 px) the media bin, preview and settings sit side by side with the timeline under them; the side columns are 184 and 264 px, 208 and 288 px from `@6xl` and 232 and 304 px from `@7xl`. Below that (phones, tablets, a laptop at 150 % zoom with the sidebar open) everything stacks in one column: the preview as tall as the video needs at that width (up to 56 % of the screen), then the timeline, the media bin and the settings. The timeline scrolls inside itself, never the page.

**Design** (the Screen Recorder's language, after OpenScreen's editor). One header row holds the title and project summary, Title, Zoom, undo and redo, the save status, Keyboard shortcuts, New and Open (icons), Save project and Export; stacked, the tools go on a second row and New, Open and Keyboard shortcuts move into a More (⋯) menu. The timeline's toolbar is one row: edit tools on the left (labelled from 1320 px of editor width, icons with tooltips below it), the transport in the middle and the timeline zoom on the right; stacked, the transport comes first and the tools scroll sideways under it. Lanes are all the same height (40 px, 64 px stacked, where each track's 44 px buttons sit under its name) with a hue dot by the name, one hue per lane kind from the app's `--timeline-*` tokens (zoom sky, video and images mint, titles violet, sound teal defined locally at the same lightness; `components/video-editor.module.css`), and an empty lane says how to fill it, with its shortcut. The media bin is a compact list (thumbnail, name, length, add; remove on hover or focus side by side). The settings are free rows under 13 px section titles on a 4 px spacing scale, 11 px labels, 12 px controls 32 px tall (44 px stacked), nothing smaller than 11 px; settings few people change fold under a **More**-style row (a clip's crop, a zoom's ease times). The Export and Keyboard shortcuts dialogs share one header bar (`Dialog` in `components/ui.tsx`). The More menu button is `components/media-tools/menu.tsx`.

## How it works

The code is in `features/video-editor/`.

| Part | Files |
| --- | --- |
| Timeline document: plain, serialisable data and pure operations (add, move, trim, split, ripple delete, duplicate, tracks, transitions) | `model/document.ts` |
| Compositing plan: which clips show at a time, at what opacity, from which source time; fades, transitions and the sound mix | `model/compose.ts` |
| Snapping, and time ↔ pixel maths for the ruler and zoom | `model/snapping.ts`, `model/timeline-scale.ts` |
| Reading and checking projects, the `.hyvideo` format | `model/project.ts` |
| Export formats, sizes, bit rates and what the browser needs | `model/export.ts` |
| Which files are accepted, and what a probe result means | `model/media.ts` |
| The frame renderer shared by the preview and the export (Canvas 2D) | `render/draw.ts` |
| The export worker and its messages | `worker/export.worker.ts`, `worker/protocol.ts` |
| Preview playback: video elements, Web Audio, seeking | `lib/preview-player.ts` |
| Media Blobs and thumbnails, import, autosave, project files, running an export | `lib/media-store.ts`, `lib/import.ts`, `lib/storage.ts`, `lib/project-file.ts`, `lib/exporter.ts` |
| State, undo, autosave timing | `hooks/use-video-editor.ts` (undo is the shared `lib/editing/history.ts`, also used by the Image Editor) |
| Screens and panels; their building blocks and look | `components/`, `components/ui.tsx`, `components/video-editor.module.css` |

**One plan, one renderer.** `planFrame(project, t)` turns the document into a list of layers for time `t`: a background, then each visible video track from the bottom up, each layer with its source, source time, crop, placement and opacity, plus full-frame black layers for dips. `drawFrame` draws that list onto any 2D canvas. The preview calls them with `<video>` elements as sources; the export worker calls them with decoded `VideoFrame`s on an `OffscreenCanvas`. That is why a crossfade or a title looks the same in both. The sound follows the same idea: `audioSpans` gives every piece of sound with its source range, speed and a `gainAt(t)` that includes volume, fades, crossfades, dips and mute.

**Placement.** A picture is first fitted inside the frame (letterboxed, centred), then scaled by `scale`, moved by `x` and `y` in project pixels from the centre, and rotated by `rotation` degrees about its centre. Crop is a fraction of the source on each side and is applied before fitting.

**Transitions.** A crossfade of length *d* is centred on the cut: the outgoing clip keeps playing for *d*/2 past its end (using source frames after its out point) and the incoming clip starts *d*/2 early, fading in from 0 to 1 over it; their sound crosses over the same way. A dip of length *d* fades the track and everything below it to black over the last *d*/2 of the first clip, then back up over the first *d*/2 of the second, and the sound dips with it. The length is limited by how much spare source each clip has, so a crossfade never runs out of frames.

**Preview.** One media element per clip near the playhead feeds the canvas and, through a `MediaElementAudioSourceNode` and a gain node, the speakers. While playing, the Web Audio clock drives the playhead and any element that drifts more than 0.2 s is re-seeked. When paused, scrubs are merged so that only the latest one runs, and the frame is drawn only after every visible element reports `seeked`. The canvas is drawn at no more than 960 px on its longer side.

**Export** runs in a worker (`hellyeah-video-export`) with Mediabunny and WebCodecs. It first plans every frame to know which source times each clip needs, then decodes each clip's frames in order (`VideoSampleSink.samplesAtTimestamps`), draws each output frame with `drawFrame` and encodes it. Sound is decoded per span, converted to 48 kHz stereo, time-stretched for speed changes with the engine's WSOLA stretcher (`lib/media/worker/time-stretch.ts`), mixed with its gain curve and encoded alongside the frames. Only a few frames per clip and a short run of sound are held at a time, so memory doesn't grow with the length of the video. MP4 sound uses the browser's AAC encoder or the engine's AAC fallback (`ensureAac`).

**There is no ffmpeg path for the timeline.** Export needs WebCodecs and an encoder for the chosen codecs. Where they are missing, the export dialog says exactly what's missing and offers the other format if that one works. It never pretends to export.

**Engine use.** The editor only adds to `lib/media`; it changes none of its existing behaviour. It uses the engine's `probe` and `frames` jobs for import and thumbnails, `openInput`, `blobTarget` and `ensureAac` from `lib/media/worker/webcodecs.ts`, the PCM converter and WSOLA time stretcher, the 48 kHz stereo edit constants and the speed limits from `lib/media/model/video-edit.ts`, and `detectMediaCapabilities` for the export check.

## Project file format (`.hyvideo`)

A ZIP archive (media is stored, not compressed again):

```
project.json        {"format": "hellyeah-video-editor", "version": 2, "project": { ... }}
media/<assetId>     the original bytes of each file in the media bin
```

`project` is a `VideoProject` (`model/document.ts`). Times are in seconds on the timeline unless they say otherwise.

```jsonc
{
  "version": 2,
  "name": "My video",                         // up to 120 characters
  "width": 1920, "height": 1080,              // even, 16–4096
  "fps": 30,                                  // 24, 25, 30 or 60
  "background": "#000000",                    // #rrggbb
  "wallpaper": null,                          // a wallpaper id, drawn instead of the colour; missing in older files
  "assets": {
    "a-…": {
      "id": "a-…",                            // same as the key; letters, digits and -, up to 64
      "name": "clip.mp4",
      "kind": "video",                        // "video" | "image" | "audio"
      "type": "video/mp4",                    // must be a type the media bin takes for that kind
      "size": 1234567,                        // bytes; must match media/<id>
      "duration": 12.5,                       // source length; 0 for images
      "width": 1920, "height": 1080,          // 0 for audio
      "hasAudio": true                        // false for images
    }
  },
  "tracks": [                                 // top track first; 1–12, at least one video and one audio track
    {
      "id": "t-…", "kind": "video", "name": "Video 1",
      "muted": false, "hidden": false, "locked": false,   // audio tracks can't be hidden
      "clips": [                              // in time order, never overlapping
        {
          "id": "c-…", "kind": "video",        // "video" | "image" on video tracks, "audio" on audio tracks
          "assetId": "a-…",                    // must exist and be of the same kind
          "start": 0,                          // where it sits on the timeline
          "duration": 4,                       // length on the timeline, at least 0.1
          "offset": 1.5,                       // source time of its first frame; 0 for images
          "speed": 1,                          // 0.25–4; offset + duration × speed must fit in the source
          "volume": 1,                         // 0–2
          "fadeIn": 0, "fadeOut": 0.5,         // 0–10 each, together no longer than the clip
          "transition": null,                  // or {"kind": "crossfade" | "dip" | "zoom", "duration": 0.1–5}, from the clip before
          "transform": { "x": 0, "y": 0, "scale": 1, "rotation": 0, "opacity": 1 },  // scale 0.05–10, rotation −360–360, opacity 0–1
          "crop": { "left": 0, "top": 0, "right": 0, "bottom": 0 },                  // fractions 0–0.9; left + right and top + bottom ≤ 0.95
          "motion": [                          // keyframes, in time order (up to 64); [] for none
            { "time": 0, "x": 0, "y": 0, "scale": 1, "easing": "linear" },     // time: seconds from the clip's start
            { "time": 4, "x": 0, "y": 0, "scale": 1.2, "easing": "linear" }    // easing: how it eases into this key
          ]
        },
        {
          "id": "c-…", "kind": "text",
          "start": 4, "duration": 3, "fadeIn": 0.3, "fadeOut": 0.3, "transition": null,
          "text": "Hello",                     // up to 500 characters; new lines allowed
          "font": "sans",                      // "sans" | "serif" | "mono"
          "bold": true, "size": 96,            // 8–600 px at project size
          "color": "#ffffff",
          "box": "#000000", "boxOpacity": 0.5, // box null for none
          "transform": { "x": 0, "y": 360, "scale": 1, "rotation": 0, "opacity": 1 }
        }
      ]
    }
  ],
  "zooms": [                                  // the Zoom lane: in time order, never overlapping
    {
      "id": "zoom-…", "start": 1, "duration": 3,           // at least 0.2 s
      "depth": 2,                                          // 1.1–4
      "focus": { "x": 0.75, "y": 0.25 },                   // target, fractions of the frame
      "easeIn": 0.6, "easeOut": 0.6,                       // 0–5 s each, together no longer than the region
      "easing": "smooth"                                   // "linear" | "ease" | "smooth" | "spring"
    }
  ]
}
```

Version 1 files (before zoom regions, keyframes and the zoom-through transition) still open, with none of those.

Opening a project checks every field, and a project that fails any check is refused with the reason rather than opened half-way. The checks:

- `format` must be `hellyeah-video-editor`, and `version` must be 1 or 2.
- Every number is within the range above, and fields the editor doesn't know are dropped. Colours are `#rrggbb`. Ids are unique across tracks and clips.
- Every asset's type is one the media bin takes. Its `media/<id>` entry must be in the ZIP, and its size must match.
- Clips on a track don't overlap and are in order. Each clip is on a track of its kind, and its media exists and is of the same kind.
- A clip never runs past the end of its source at its speed. Images and titles are at most an hour long.
- A transition sits only on a clip that touches the clip before it, and is no longer than both clips allow.
- Fonts and transition kinds are from the lists above.

The same check runs on what autosave restores, so a damaged saved project is reported on the page and never half-loaded.

## Tests

- `npm test` runs `tests/features/video-editor/model.test.ts`. It covers:
  - clip operations (add, move, trim, split, ripple delete, duplicate, locked tracks) and snapping
  - the compositing plan, fades, crossfades and dips, and the sound gain curves
  - undo and redo, export sizes and checks, and timeline maths
  - project round trips and refusing damaged projects
- `tests/architecture/registry.test.ts` checks that the tool is registered as available and found by search and by dropped files.
- `tests/browser/video-editor.spec.ts` (Playwright) runs on clips, an image and a tone generated in the page:
  - **Build a project:** two coloured clips (one trimmed, one moved and split), a still, a title and a music track, with a crossfade. The preview pixels are checked at several times, and an MP4 export is probed for its length, size, sound and frame colours against the preview. Undo and redo are checked, and a reload restores the project from autosave.
  - **Project files:** a `.hyvideo` file is saved and reopened. A file that isn't a project, one with a clip sped past the limit, and one missing its media are each refused with their reason.
  - **Cancelling:** an export is cancelled and its worker is gone.
  - **Keyboard:** Delete in the title text field doesn't delete the clip, the shortcuts work, and Ctrl + K still opens search.
  - **Performance:** with 10 clips on the timeline, no frame while scrubbing or moving clips takes more than 250 ms.
  - **WebM:** a WebM export with a 2× clip, a dip to black and a clip dragged in from the media bin.
- `tests/browser/video-zoom.spec.ts` (Playwright) on generated clips:
  - **Zoom region:** a 2× zoom aimed at a corner magnifies the preview and the export inside it, and nothing outside it.
  - **Ken Burns:** a pan preset writes keys that move the picture; the compact key list opens one key at a time, Jump to key moves the playhead, a key added at the playhead opens, and edits and undo show in the preview.
  - **Zoom-through:** two box clips exported across a 1 s zoom-through; each clip's zoom, measured frame by frame from its box's edge, matches the model (outgoing 1→2.6×, incoming 1.35→1×) within 3%.

## Known limits

- **No ffmpeg fallback.** Export needs WebCodecs (current Chrome and Edge, or Safari 17 or later) and the encoders for the chosen format. Imported files must be decodable by the browser; others should go through Convert Video first.
- **Transitions** sit only between two touching clips on the same track. A crossfade draws the incoming clip over the outgoing one, which is an exact mix only when both are opaque and fill the frame.
- **Shuttling backwards** (J) is silent, and is a series of seeks rather than smooth playback.
- **Preview size.** The preview is drawn at no more than 960 px on its longer side. The export is always drawn at the export size.
- **Text** uses the system sans, serif and monospace fonts, so the same project can look slightly different on another computer.
- **Selection.** One clip is selected at a time. There is no multi-select, grouping or linked audio and video: a video's sound plays with its clip, and **Separate audio** in the inspector moves it onto its own audio track (the video is then silent). There is no linking: after that, moving the video doesn't move its sound.
- **Thumbnails** aren't saved. They are made again on import, on restore and on opening a project.
- **Autosave** keeps one project, the one that's open. Use project files to keep several. Large media can fill the browser's storage quota; the save status then says “Couldn’t autosave”.

## Planned

- An ffmpeg.wasm export path for browsers without WebCodecs.
