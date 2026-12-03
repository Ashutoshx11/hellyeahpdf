# Screen Recorder

`/tools/screen-recorder` in Product Studio. Record a screen, window or tab (with the microphone and camera as separate tracks), then polish it into a product demo and export MP4 or GIF. Everything runs in the browser tab; nothing is uploaded.

## What it does

- **Record.** `getDisplayMedia` for the screen, window or tab, with tab or system audio where the browser offers it; the microphone and camera through `getUserMedia`, each recorded by its own `MediaRecorder`. Optional 3-second countdown, pause and resume, stop, discard. Browsers that can't record the screen (phones, tablets) get a plain message and can still edit an existing file. Permission errors say which device and what to do.
- **Crash-safe takes.** Each track is written to IndexedDB (`hell-yeah-screen-takes`) every second while recording. If the tab crashes or reloads mid-take, the next visit offers **Recover** or **Discard**. With **Keep files after reload** off, takes stay in memory only.
- **Import.** Drop or choose an MP4, WebM, MOV or MKV recording, or a `.hyscreen` project. Recorded WebM is remuxed in a worker so it seeks properly.
- **Style.** Background: 12 home-made wallpapers, a solid colour, a two-colour gradient or your own image. Frame: padding, corner radius, shadow (none to strong), inset. Output: 16:9, 9:16, 1:1 or 4:3 at 720p to 4K.
- **Camera bubble.** 8 snap positions, size, circle or rounded square with roundness, mirror, border width and colour. Hide it for stretches on the Camera lane (it fades out and back in).
- **Zooms.** Depth 1.25× to 5×, transition length, easing (smooth spring, snappy, linear), and a target picked by dragging a box on the preview. Zooms closer than 1.5 s pan from one to the next instead of zooming out. Optional motion blur averages up to 5 sub-frame samples while the camera moves.
- **Suggest zooms** compares downscaled frames (about 4 per second) and proposes zooms where the picture changes in one small area, such as typing, menus or a panel opening. It can't see the cursor, and this tool doesn't follow or restyle the cursor.
- **Timeline.** Lanes for the clip (trim handles, cuts shown hatched), zooms, speed (0.25× to 4×, pitch kept), camera, notes and the sound's waveform. Drag to move or resize; edges snap to other items and the playhead, with a guide. Zoom with − / + / 0 or Ctrl + wheel.
- **Notes.** Text (size, colour, bold, backdrop; none, fade, pop, slide or typewriter animation), arrows and images, moved on the preview and timed on the timeline. **Stick to the screen** (on by default for arrows and images, off for text) makes a note follow a zoom: it moves with the part of the recording it points at and keeps its size; off, it stays put on the finished frame. Positions are stored as they sit on the unzoomed frame, so the preview's handles and the export use the same mapping (`noteTransform` in `render/draw.ts`).
- **Captions.** Whisper on this device (the speech tools' engine and model cache). The transcript is editable: select words and press Delete to cut that part of the video; do it again to put it back. Whisper times phrases, so word times inside a phrase are estimated. Download SRT or VTT, or burn captions into the export.
- **Undo and redo** (Ctrl + Z, Ctrl + Shift + Z or Ctrl + Y); a drag is one step.
- **Autosave** to IndexedDB (`hell-yeah-screen-recorder`) and **project files** (`.hyscreen`: a zip with `project.json` and the recordings and images).
- **Export.** MP4 (H.264 + AAC) at 30 or 60 fps, or a GIF (480–960 px wide, 8–15 fps, up to 900 frames). Frames are composed on an OffscreenCanvas in a worker and encoded with WebCodecs through Mediabunny; without an H.264 encoder the tool renders VP9 and converts with ffmpeg.wasm. Progress and Cancel.

Layout: one column on phones and tablets; preview and inspector side by side with the timeline below from 896 px of editor width. On a 1024–1279 px screen with the app's sidebar open (672–895 px for the editor) a compact version of that layout is used, with a 264 px inspector (`.workspace*` in `components/screen-recorder.module.css`).

Shortcuts: Space play/pause, ← → step (Shift: 1 s), Home/End, Z zoom, C cut, S speed, T text, A arrow, [ and ] trim to the playhead, Delete removes the selected item, Esc deselects.

## How it works

All times in the project are **source time** (seconds into the screen recording). `model/timeline.ts` turns trim, cuts and speed regions into segments of the finished video (program time) and maps between the two. Zoom transitions are measured in program time so a sped-up stretch doesn't rush them.

| Part | Files |
| --- | --- |
| Project data, validation, `.hyscreen` format | `model/project.ts`, `model/parse.ts`, `lib/project-file.ts` |
| Time mapping, cuts and speeds | `model/timeline.ts` |
| Zoom easing and camera (from OpenScreen, MIT) | `model/zoom.ts` |
| Suggested zooms (frame differencing) | `model/suggest.ts` |
| Layout and wallpapers | `model/layout.ts` |
| Transcript → cuts and caption cues | `model/transcript.ts` |
| One renderer for the preview and the export | `render/draw.ts` |
| Recording and crash-safe takes | `lib/recorder.ts`, `lib/takes.ts` |
| Preview player | `lib/player.ts` |
| Worker: remux, waveform, activity, export | `worker/screen.worker.ts`, `lib/jobs.ts` |

Tests: `tests/features/screen-recorder/model.test.ts` (model) and `tests/browser/screen-recorder.spec.ts` (recording with Chromium’s fake devices, crash recovery, an imported file edited and exported to MP4 and checked frame by frame, a GIF export read back block by block for its size, frame count, delays and looping, Suggest zooms on a synthetic video where one corner changes, notes sticking to a zoom, project files and reload).
