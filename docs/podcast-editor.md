# Podcast Editor

`/tools/podcast-editor` in Audio Studio. A multitrack editor for podcast episodes that can also make audiograms (short videos for social posts). Everything runs in the browser tab and your recordings are never uploaded. The only download is the Whisper speech model, and it happens only if you ask for a transcript and agree to the download first.

## What it does

- **Tracks.** A new episode starts with Host, Guest (voice) and Music tracks. You can add up to 16 voice, music or sound-effect tracks. Each track has:
  - a name;
  - volume (−30 to +12 dB);
  - mute and solo (mute wins when a track has both).
- **Clips.**
  - **Import.** Use the + on a track, or drop files on a lane (a clip lands where you drop it) or anywhere on the editor (it goes onto the selected track). Anything the browser can decode works, including the sound of MP4/WebM/MOV videos.
  - **Move and trim.** Drag a clip to move it, also onto another track. Drag its edges to trim.
  - **Snapping.** Moves and trims snap to other clip edges, chapters and the playhead (the magnet button turns this off). Escape cancels a drag.
  - **Split, delete and ripple delete.** Splitting at the playhead (S) cuts the selected clip, or every clip under the playhead. Ripple delete closes the gap on that track.
  - **Clip level and fades.** Each clip has a level (−24 to +12 dB), a fade in and a fade out.
  - **Crossfade with next.** This overlaps a clip with the next one on its track by the time you set. Any overlap on a track plays as an equal-power crossfade.
- **Timeline.** Every clip shows its waveform, drawn at any zoom from the recording's 10 ms peaks. Use the buttons to zoom in, zoom out or fit the episode. The timeline scrolls inside itself. Click the ruler or an empty lane to move the playhead.
- **Playback** uses Web Audio. The playhead follows the sound, and edits are heard straight away.
- **Keys:**
  - Space plays or pauses;
  - ← / → move 1 s (Shift: 5 s);
  - S splits;
  - Delete or Backspace deletes the selected clip (Shift: ripple delete);
  - Ctrl/⌘ + Z undoes, and Ctrl/⌘ + Shift + Z or Ctrl + Y redoes;
  - ? opens the **Keyboard shortcuts** dialog (also in the header, or its More menu on narrow screens).

  None of these act while you type in a field. The app's Ctrl + K, Ctrl + B and Ctrl + Shift + B keep working.
- **Remove silence, per clip.** Pauses quieter and longer than the values you set are cut, leaving the amount you choose on each side. This uses the same detector as the Remove Silence tool. The kept parts become clips laid end to end with 10 ms join fades, and later clips on the track move up. The panel shows how many pauses it will cut, and their total length, before you press the button.
- **Noise reduction, per clip.** RNNoise (the Noise Reduction tool's engine) cleans the part of the recording the clip plays. The result is a new mono 48 kHz recording, and the clip is pointed at it. Undo goes back to the original.
- **Loudness.**
  - **Normalise** measures the whole mix and sets the episode level so it reaches −16 LUFS (stereo) or −19 LUFS (mono), the usual podcast targets, or −14 LUFS for streaming.
  - **Measure** only reports the level. You can also set the episode level by hand.
  - If the mix changes after normalising, the panel and the Export tab say so.
- **Music ducking.** Music and effects tracks dip while anyone on a voice track speaks. You set the amount (dB), attack, release, the voice threshold, and a hold that keeps the music down between words. The attack starts early, so the music is already down when the voice begins.
- **Chapters.** Markers on the timeline with titles. Add one at the playhead, then edit its time and title or jump to it. They export as a text list (`00:00:00 Intro`) or as Podcasting 2.0 JSON chapters (version 1.2.0). They are also written into MP3 files as ID3 chapters (`CHAP` and `CTOC` frames, read by most podcast apps).
- **Transcript (optional).** This uses Whisper (the Speech to Text tool's engine, with the same model cache and download consent).
  - The episode is mixed to 16 kHz mono and transcribed in the tab, for up to 60 minutes.
  - Phrases line up with the timeline. Click one to go there, and the current phrase is highlighted while playing.
  - Exports SRT, VTT and TXT. The transcript is saved with the project, and the panel says when the episode has changed since it was made.
  - Planned: editing the audio by deleting words from the transcript. Whisper's timestamps are per phrase, not per word, so the editor can't yet cut words safely.
- **Export episode.**
  - **Formats:**
    - MP3, encoded with ffmpeg.wasm, which downloads once from this site;
    - M4A (AAC);
    - OGG (Opus);
    - WAV (16-bit);
    - FLAC.
  - **Settings:** a bitrate from 64 to 256 kb/s for lossy formats, and stereo or mono.
  - The export shows progress and can be cancelled. MP3s get an ID3 tag with the episode title and the chapters.
- **Audiogram.**
  - **Range:** at most 2 minutes of the episode.
  - **Size:** square 1080 × 1080, 9:16 1080 × 1920 or 16:9 1920 × 1080.
  - **Bars:**
    - Spectrum bars are loudness in pitch bands, low to high.
    - Waveform bars are the level of the last 0.6 s.
    - Either way, they are worked out from the real mix, 30 times a second.
  - **Look:** a background colour or image, a colour for the bars and title, and the episode title. Captions are optional and come from the transcript.
  - **Output:** MP4 (H.264 and AAC) or WebM (VP9 and Opus), with progress, cancel, a preview and a download.
- **Autosave.** The open episode is saved to this browser's IndexedDB as you work, in the database `hell-yeah-podcast-editor`. The document is stored as data and each recording as a Blob, so a reload brings it back. The **Keep files after reload** setting turns this off and deletes what was kept.
- **Project files.** **Save project** downloads a `.hypodcast` file, and **Open** opens one (see below). You can also drop one on the editor.

## Layout and design

The editor follows the Screen Recorder's house style (after OpenScreen's editor). It is one column on phones and tablets, and the timeline and a 360 px side panel sit side by side from 840 px of editor width (`@4xl`; the app's rem is 15 px).

- **Header.** One row: the title and episode summary, the save status, undo and redo, then the project actions as icons (Keyboard shortcuts, New, Open, Save). Stacked, New, Open and Keyboard shortcuts move into a More (⋯) menu so the row never wraps.
- **Toolbar.** One row at every width: go to start, play, stop, the time, split, then zoom and snapping on the right. On narrow editors the zoom slider, zoom buttons and stop give way (pinch zooms), and Fit stays.
- **Tracks.** Each track takes its own calm hue from the app's `--timeline-*` tokens, in order: sky, violet, amber, mint, coral, then round again. Its clips and the chip by its name share the hue; clip text is the timeline's dark ink, which reads on every hue in both themes. Lanes are an even 64 px (100 px stacked, so every track control is a 44 px target). An empty lane says how to fill it.
- **Side panel.** Six tabs in one segmented row that doesn't wrap. Sections have 13 px titles on a 4 px spacing scale, with 12 px controls and body text and 11 px labels; nothing is smaller than 11 px. Controls are 32 px side by side and 44 px stacked. Settings few people change fold under a More-style row: what counts as a pause, the episode level by hand and how loudness is measured, the ducking's timing and threshold, the transcript's spoken language, and the audiogram's colours and background image.
- **Dialogs** share one header bar (an icon, a 13 px title and a close button).

## How it works

The code is in `features/podcast-editor/`.

| Part | Files |
| --- | --- |
| Document model, as plain serialisable data with pure operations: tracks, clips, move, trim, split, ripple, crossfade, cut, snapping, mute/solo, the mix's fingerprint | `model/document.ts` |
| The mix plan and block mixer that playback and every export use | `model/mix.ts` |
| Ducking: the voice sidechain and the gain curve | `model/ducking.ts` |
| Loudness targets and the gain that reaches them | `model/loudness.ts`, using [`lib/audio/loudness.ts`](../lib/audio/loudness.ts) (BS.1770) |
| Per-clip silence, noise-reduction and memory limits | `model/episode-tools.ts`, using [`lib/audio/silence.ts`](../lib/audio/silence.ts) |
| Chapters (TXT and JSON) and the ID3v2.3 writer and reader | `model/chapters.ts`, `model/id3.ts` |
| Export formats and engine jobs | `model/export.ts` |
| Audiogram layout, bar levels (FFT) and captions | `model/audiogram.ts` |
| The `.hypodcast` format and its checks | `model/project.ts` |
| The editor's worker: decoded recordings, analysis, mixing, metering, audiogram sound | `lib/podcast.worker.ts`, `lib/protocol.ts`, `lib/client.ts` |
| Playback | `lib/player.ts` |
| Long jobs: measuring, export, the transcript's WAV, noise reduction, audiograms | `lib/jobs.ts` |
| Autosave and project files | `lib/projects.ts` (shared helpers in [`lib/projects/`](../lib/projects)) |
| State, undo history, playback and tasks | `hooks/use-podcast-editor.ts` |
| Page, timeline and panels | `components/` |

**One mix.** Each recording is decoded once (by the media engine, at its own rate), resampled to 48 kHz and held in the editor's worker as 16-bit samples. That is half the memory of 32-bit floats, with a budget of 1 GiB: about 93 minutes of stereo or 3 hours of mono.

The document becomes a *mix plan*: each clip's frames, gain, fades and crossfade shapes, plus the ducking curve. The worker mixes any stretch of it on request with `mixBlock`, and the same function is used everywhere:

- playback;
- loudness;
- export;
- the transcript's audio;
- the audiogram's sound and bars.

So what you hear is what you export. The browser tests check the exported WAV sample by sample against the sum of the clips.

**Playback** is a 48 kHz `AudioContext`. It plays half-second buffers, each mixed by the worker and scheduled at the exact frame where the last one ends, kept 1.5 s ahead. The playhead is read from the context's output clock, so it stays in sync with the sound.

**Ducking** is worked out ahead of time rather than as a live compressor, so playback and export always agree.

1. The voice tracks' 10 ms RMS envelopes are summed into a sidechain.
2. Windows louder than the threshold count as speech, and pauses shorter than the hold are filled in.
3. The music's gain moves down linearly over the attack, which starts *before* the speech, and back up over the release after it.

**Export** mixes 5-second pieces into a WAV, which is gathered into Blobs every 64 MB so a long episode isn't held in memory twice. For formats other than WAV, the media engine then encodes that WAV as a stream: WebCodecs where the browser can, and ffmpeg.wasm for MP3 and FLAC. Cancelling stops between pieces or inside the encoder.

**Audiograms** are a new, additive media-engine job, `audiogram` ([`lib/media/worker/audiogram.ts`](../lib/media/worker/audiogram.ts)). The editor works out the layout, bar heights and captions (in `model/audiogram.ts`) and sends them with the mixed sound. The engine draws each frame on an OffscreenCanvas and encodes it with WebCodecs through Mediabunny.

## Loudness: how it's measured (and what isn't)

- The measurement is **integrated loudness per ITU-R BS.1770-4**: K-weighted, with 400 ms blocks overlapping by 75 %, an absolute gate at −70 LUFS and a relative gate 10 LU below. It is taken on the whole mix as it will be exported (ducking, fades and episode level included), in the channel layout you choose. The −19 LUFS mono target accounts for a mono file playing on both speakers.
- The level is held back so the **true peak** stays at or under −1 dBTP. True peak is measured by 4× oversampling (BS.1770-4 Annex 2, in `TruePeakMeter`), so it catches peaks between samples. A quiet mix with loud peaks therefore ends up below the target rather than clipped, and the message says so.
- There is no limiter or compressor, and a lossy encode (MP3, AAC, Opus) can still peak slightly above −1 dBTP. If a platform requires a stricter ceiling, leave more headroom or limit the episode elsewhere.
- Loudness *range* (LRA) and short-term or momentary loudness aren't shown.

## Project file format (`.hypodcast`)

A ZIP archive:

```
project.json      {"format": "hellyeah-podcast-editor", "version": 1, "document": { ... }}
media/<assetId>   the original bytes of each recording the document uses
```

`document` is a `PodcastDocument` (`model/document.ts`). All times are in seconds on a 48 kHz grid, and all levels in dB:

```jsonc
{
  "version": 1,
  "name": "Episode 12",
  "tracks": [{ "id": "track-…", "name": "Host", "kind": "voice", "volume": 0, "muted": false, "solo": false }],  // kind: voice | music | sfx
  "clips": [{
    "id": "clip-…", "trackId": "track-…", "assetId": "asset-…",
    "start": 12.5,                  // on the timeline
    "offset": 3.25,                 // into the recording
    "duration": 40,
    "gain": 0, "fadeIn": 0.5, "fadeOut": 0
  }],
  "assets": { "asset-…": { "name": "host.wav", "type": "audio/wav", "duration": 3600.2, "channels": 2, "bytes": 691238444, "origin": "import" } },  // origin: import | denoised
  "chapters": [{ "id": "chapter-…", "time": 0, "title": "Intro" }],
  "ducking": { "enabled": true, "amount": 12, "attack": 0.3, "release": 0.8, "threshold": -40, "hold": 0.4 },
  "master": { "gain": 3.2, "target": -16, "measured": -19.2, "channels": 2, "mixKey": "…" },  // target/measured null when set by hand
  "transcript": null              // or { "cues": [{ "start": 0, "end": 4.2, "text": "…" }], "language": "en", "model": "Whisper Tiny", "mixKey": "…" }
}
```

`mixKey` is a fingerprint of everything that changes the sound (clips, audible tracks, ducking). A loudness measurement or transcript made from a different mix is marked out of date.

**Checks.** Opening a project checks every field. Levels, fades and ducking values are clamped to their ranges. These are refused with a message, and the open episode stays as it was:

- a file that isn't a ZIP, has no `project.json`, or has a different `format`;
- a newer `version`;
- no tracks, or more than 16 tracks, 5000 clips or 255 chapters;
- a duplicate id, an unknown track kind, or a field that isn't a number;
- a clip on a missing track, playing a missing recording, or playing past the end of its recording;
- a recording that is missing from the file or isn't the size the document says;
- a recording that doesn't decode.

The same checks run on what autosave restores.

## Tests

- `npm test` runs `tests/features/podcast-editor/podcast-model.test.ts`. It covers:
  - the timeline operations, snapping, mute and solo;
  - the mix plan and block mixer, crossfades and the ducking curve;
  - loudness targets and gain;
  - chapters, and ID3 round trips;
  - project validation and refusals;
  - audiogram layout, bars and captions;
  - silence spans;
  - asset remapping.

  `tests/architecture/registry.test.ts` checks the tool is listed, routed and no longer planned.
- `tests/browser/podcast-editor.spec.ts` (Playwright) builds episodes from WAVs written in the test, and checks:
  - a two-voice-plus-music episode with move (with snap), trim, split, undo and redo, crossfade, mute and solo, with the WAV export checked sample by sample against the expected sum;
  - ducking depth (−12 dB under voice, already down when it starts);
  - loudness at −16 LUFS stereo and −19 LUFS mono within 1 dB, measured on the export;
  - an MP3 with an ID3 chapter, and an M4A;
  - remove silence and noise reduction (noise floor down by more than 10 dB);
  - an audiogram MP4: its size, length and sound, bars that rise and fall with the audio, and cancelling one;
  - autosave after a reload, saving and reopening `.hypodcast`, and refusing three kinds of damaged file;
  - the Whisper transcript, behind consent and served from `tests/.cache`, with seek and SRT, VTT and TXT exports;
  - the phone layout.

## Known limits

- **Memory.** Recordings are held decoded in the tab, up to about 93 minutes of stereo (or 3 hours of mono) per project. A recording that doesn't fit is refused with a message.
- **Noise reduction** works on up to 20 minutes of a clip at a time, and its output is mono.
- **Loudness** is BS.1770 integrated loudness with a true-peak ceiling. There is no limiter (see above).
- **Chapters** are written only into MP3 files. For other formats, export them as TXT or JSON.
- **WAV export** is limited to 4 GB (about 6 hours of 48 kHz stereo).
- **Transcripts** cover up to 60 minutes, with timestamps per phrase. Text-based editing (cutting audio by deleting words) is **planned**.
- **Audiograms** need a browser that can encode video with WebCodecs (recent Chrome and Edge do; the editor says so when one can't), and are at most 2 minutes.
- There are no per-clip effects beyond level and fades (no EQ or compression), no automation curves, no recording from a microphone, and no multi-select.
- Autosave keeps one episode (the one that's open). Use project files to keep several.
