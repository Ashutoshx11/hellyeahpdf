# Screen Recorder

`/tools/screen-recorder` in Product Studio. Record a screen, window or tab (with the microphone and camera as separate tracks), then polish it into a product demo and export MP4 or GIF. Everything runs in the browser tab; nothing is uploaded.

## What it does

- **Record.** `getDisplayMedia` for the screen, window or tab, with tab or system audio where the browser offers it; the microphone and camera through `getUserMedia`, each recorded by its own `MediaRecorder`. Optional 3-second countdown, pause and resume, stop, discard. Browsers that can't record the screen (phones, tablets) get a plain message and can still edit an existing file. Permission errors say which device and what to do.
- **Crash-safe takes.** Each track is written to IndexedDB (`hell-yeah-screen-takes`) every second while recording. If the tab crashes or reloads mid-take, the next visit offers **Recover** or **Discard**. With **Keep files after reload** off, takes stay in memory only.
- **Import.** Drop or choose an MP4, WebM, MOV or MKV recording, or a `.hyscreen` project. Recorded WebM is remuxed in a worker so it seeks properly.
- **Style.** Background: 12 home-made wallpapers, a solid colour, a two-colour gradient or your own image. Frame: padding, corner radius, shadow (none to strong), inset. Output: 16:9, 9:16, 1:1 or 4:3 at 720p to 4K.
- **Looks.** Eight one-click Looks at the top of the Style tab (Studio, Clean, Midnight, Keynote, Orbit, Desk, Sunset, Mono) restyle the whole video at once: background, padding, roundness, shadow, window or device frame, 3D camera, and the camera bubble's shape and border. Each thumbnail is the real renderer drawing your recording at the playhead. Applying one is one undo step; the crop, inset, output size, captions, volumes, address, green-screen key and the bubble's place and size are kept.
- **Window or device.** The recording can sit in a browser window (light or dark, with an address bar you type), a laptop or a desktop monitor (graphite or silver), the same drawings as Device Mockups (`lib/graphics/device-frames.ts`). The frame takes the recording's shape, so nothing is cropped to fit.
- **3D camera.** Off, screen turned left, screen turned right, or orbit (after OpenScreen), for the whole video or only during zooms, with a strength. Over the whole video the orbit drifts slowly; during zooms it swings toward what each zoom looks at (this tool doesn't track the cursor). The layout is sized for every angle the look can take, so the screen doesn't breathe. Drawn with the perspective mesh Device Mockups uses, on the same code path for the preview and the export.
- **Crop.** Precise crop of the captured area, to cut off a browser's tabs or the taskbar: drag the edges, corners or middle on the preview (arrow keys nudge a focused handle by 1 px, Shift 10 px), or type left, top, width and height in the recording's pixels. Zooms and the inset work inside the crop.
- **Camera bubble.** 8 snap positions, size, circle or rounded square with roundness, mirror, border width and colour. Hide it for stretches on the Camera lane (it fades out and back in). **Green screen** keys out a colour (tolerance, softness, spill pulled out of the edges) on a canvas, the same on the page and in the export; the person is cut out and floats over the video with a soft shadow. There's no background blur: the only segmentation model in the repository (ISNet, 88 MB, about 13 s a picture on the CPU) is far too heavy for live video.
- **Camera only.** Record just the webcam and microphone, for talking-head clips. The webcam takes the screen's place, so the whole editor (Looks, zooms, captions, cuts) works on it. It needs no screen sharing, so it also works on phones and tablets.
- **Zooms.** Depth 1.25× to 5×, transition length, easing (smooth spring, snappy, linear), and a target picked by dragging a box on the preview. Zooms closer than 1.5 s pan from one to the next instead of zooming out. Optional motion blur averages up to 5 sub-frame samples while the camera moves.
- **Suggest zooms** compares downscaled frames (about 4 per second) and proposes zooms where the picture changes in one small area, such as typing, menus or a panel opening. It can't see the cursor, and this tool doesn't follow or restyle the cursor.
- **Speed ramps.** A speed change can ease in and out (Ramp, up to 2 s) instead of jumping: the rate changes in a straight line across the join, centred on it and never taking more than half of either side, and not across a cut. The sound keeps its pitch, in the preview (the browser's `preservesPitch`) and in the export (WSOLA with a changing tempo).
- **Timeline.** Lanes for the clip (trim handles, cuts shown hatched), zooms, speed (0.25× to 4×, pitch kept), camera, notes and the sound's waveform. Drag to move or resize; edges snap to other items and the playhead, with a guide. Zoom with − / + / 0 or Ctrl + wheel.
- **Notes.** Text (size, colour, bold, backdrop; none, fade, pop, slide or typewriter animation), arrows and images, moved on the preview and timed on the timeline. **Stick to the screen** (on by default for arrows and images, off for text) makes a note follow a zoom: it moves with the part of the recording it points at and keeps its size; off, it stays put on the finished frame. Positions are stored as they sit on the unzoomed frame, so the preview's handles and the export use the same mapping (`noteTransform` in `render/draw.ts`).
- **Captions.** Whisper on this device (the speech tools' engine and model cache). The transcript is editable: select words and press Delete to cut that part of the video; do it again to put it back. Whisper times phrases, so word times inside a phrase are estimated. Download SRT or VTT (timed on the finished video, cuts and speed applied), or burn captions into the export.
- **Caption styles.** Bottom, top or a custom place dragged on the preview (the Captions handle; arrow keys nudge it); Sans, Serif, Mono or Heavy (system fonts, so the preview and the export worker draw the same ones); bold; size; text colour; a box (colour and opacity), an outline or a soft shadow; at most 1, 2 or 3 lines (a longer phrase shows a page at a time); and **Highlight each word as it’s said**, which colours the word being spoken using the estimated word times. `render/captions.ts` draws them for the preview and the export alike.
- **Translated captions.** English from any language with Whisper’s own *translate* task; German, French, Spanish or Italian from English with an OPUS-MT model (about 110–135 MB, asked for with the speech tools’ download prompt, pinned to a commit and kept in the browser for offline use). Speech in another language goes through English first (Whisper, then OPUS-MT). Every translated phrase is editable; the translation can be shown in the burned-in captions instead of the transcript and saved as its own SRT or VTT. Machine translation makes mistakes, and the panel says so.
- **Undo and redo** (Ctrl + Z, Ctrl + Shift + Z or Ctrl + Y); a drag is one step.
- **Autosave** to IndexedDB (`hell-yeah-screen-recorder`) and **project files** (`.hyscreen`: a zip with `project.json` and the recordings and images). The look lives in an optional `style.look`, so format 1 is unchanged: older projects open with no frame, flat and uncropped.
- **Export.** MP4 (H.264 + AAC) at 30 or 60 fps, or a GIF (480–960 px wide, 8–15 fps, up to 900 frames). Frames are composed on an OffscreenCanvas in a worker and encoded with WebCodecs through Mediabunny; without an H.264 encoder the tool renders VP9 and converts with ffmpeg.wasm. Progress and Cancel.

Layout: one column on phones and tablets; preview and inspector side by side with the timeline below from 896 px of editor width. On a 1024–1279 px screen with the app's sidebar open (672–895 px for the editor) a compact version of that layout is used, with a 264 px inspector (`.workspace*` in `components/screen-recorder.module.css`).

Shortcuts: Space play/pause, ← → step (Shift: 1 s), Home/End, Z zoom, C cut, S speed, T text, A arrow, [ and ] trim to the playhead, Delete removes the selected item, Esc deselects. Every one can be changed in **Keyboard shortcuts** (the keyboard button in the toolbar, or ?): Change, then press the new keys; a key already used is refused with the name of the action using it; reset one or all. Choices are kept in this browser (`localStorage`). Shortcuts never fire while typing in a field.

## How it works

All times in the project are **source time** (seconds into the screen recording). `model/timeline.ts` turns trim, cuts and speed regions into segments of the finished video (program time) and maps between the two. Zoom transitions are measured in program time so a sped-up stretch doesn't rush them.

| Part | Files |
| --- | --- |
| Project data, validation, `.hyscreen` format | `model/project.ts`, `model/parse.ts`, `lib/project-file.ts` |
| Time mapping, cuts and speeds | `model/timeline.ts` |
| Speed ramps (closed-form time maps) | `model/ramps.ts` |
| Caption look, groups, translation, subtitle timing | `model/captions-style.ts`, `render/captions.ts` |
| Caption translation (OPUS-MT worker) | `lib/speech/model/translation.ts`, `lib/speech/runtime/translate.worker.ts` |
| Keyboard shortcuts (from OpenScreen, MIT) | `lib/shortcuts.ts` |
| Zoom easing and camera (from OpenScreen, MIT) | `model/zoom.ts` |
| Suggested zooms (frame differencing) | `model/suggest.ts` |
| Layout and wallpapers | `model/layout.ts` |
| Looks, frame, 3D camera, crop, green screen | `model/look.ts`, `model/look-presets.ts`, `model/camera3d.ts` (from OpenScreen, MIT), `render/frame.ts`, `render/chroma.ts` |
| Transcript → cuts and caption cues | `model/transcript.ts` |
| One renderer for the preview and the export | `render/draw.ts` |
| Recording and crash-safe takes | `lib/recorder.ts`, `lib/takes.ts` |
| Preview player | `lib/player.ts` |
| Worker: remux, waveform, activity, export | `worker/screen.worker.ts`, `lib/jobs.ts` |

Tests: `tests/features/screen-recorder/model.test.ts` (model), `tests/features/screen-recorder/look.test.ts` (Looks, crop, 3D angles and layout, chroma key), `tests/browser/screen-recorder-looks.spec.ts` (a Look, the laptop frame and the 3D camera, the crop and the green-screen key, each exported and checked pixel by pixel; camera-only recording) and `tests/browser/screen-recorder.spec.ts` (recording with Chromium’s fake devices, crash recovery, an imported file edited and exported to MP4 and checked frame by frame, a GIF export read back block by block for its size, frame count, delays and looping, Suggest zooms on a synthetic video where one corner changes, notes sticking to a zoom, project files and reload).
