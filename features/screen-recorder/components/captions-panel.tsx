"use client"

import * as React from "react"
import { CheckCircle2, CloudDownload, Download, Scissors, Square, Trash2 } from "lucide-react"

import { ConsentDialog, describeRun } from "@/components/media-tools/speech-consent"
import { useTranscription } from "@/components/media-tools/use-transcription"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { toSrt, toVtt } from "@/lib/speech/model/cues"
import { downloadBytes, formatMegabytes, LANGUAGES, MAX_TRANSCRIBE_SECONDS, WHISPER_MODELS, type WhisperModelId } from "@/lib/speech/model/whisper"
import { cn } from "@/lib/utils"

import { fileStem, type ScreenProject } from "../model/project"
import { captionCues, toggleWords, wordIsCut, wordsFromPhrases } from "../model/transcript"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import { PlayerContext } from "./player-context"
import { Choice, ProgressBar, Section, SliderRow, softButton, SwitchRow } from "./ui"

/**
 * Captions with Whisper, on this device (the speech tools' engine, model cache and download consent). The
 * transcript is editable: select words and delete them to cut that part of the video; delete cut words again to
 * put them back. Captions can be burned into the export.
 */
export function CaptionsPanel({ editor, doc, onNotice }: { editor: ScreenEditor; doc: ScreenProject; onNotice: (text: string, error?: boolean) => void }) {
  const speech = useTranscription("screen-recorder")
  const { settings, setSettings, model, cache, run, consent } = speech
  const [anchor, setAnchor] = React.useState<number | null>(null)
  const [focus, setFocus] = React.useState<number | null>(null)
  const transcript = doc.transcript
  const source = doc.sources.mic ?? (doc.sources.screen?.hasAudio ? doc.sources.screen : null)
  const tooLong = (source?.duration ?? 0) > MAX_TRANSCRIBE_SECONDS
  const busy = speech.running || consent !== null

  async function transcribe() {
    if (!source) return
    const blob = editor.media.get(source.id)
    if (!blob) return onNotice("The recording’s sound is missing.", true)
    const result = await speech.transcribe(new File([blob], source.name, { type: source.type }))
    if (!result) return
    const words = wordsFromPhrases(result.cues, source.kind === "mic" ? source.offset : 0)
    editor.commit((value) => ({ ...value, transcript: { words, language: result.language, model: result.model, source: source.kind === "mic" ? "mic" : "screen" } }))
    onNotice(`Transcribed ${words.length} word${words.length === 1 ? "" : "s"} with ${result.model}.`)
  }

  const selected = anchor !== null && focus !== null ? [Math.min(anchor, focus), Math.max(anchor, focus)] as const : null
  const cutSelection = () => {
    if (!transcript || !selected) return
    editor.commit((value) => ({ ...value, cuts: toggleWords(value, transcript.words, selected[0], selected[1]) }))
  }

  const save = (format: "srt" | "vtt") => {
    const cues = captionCues(doc)
    const body = format === "srt" ? toSrt(cues) : toVtt(cues)
    downloadPdfArtifact(new Blob([body], { type: `${format === "srt" ? "application/x-subrip" : "text/vtt"};charset=utf-8` }), `${fileStem(doc.name)}.${format}`)
  }

  const captions = doc.style.captions
  const setCaptions = (patch: Partial<typeof captions>) => editor.commit((value) => ({ ...value, style: { ...value.style, captions: { ...value.style.captions, ...patch } } }))
  const setCaptionStyle = (patch: Partial<typeof captions.style>, live = false) => {
    const base = editor.present ?? doc
    const next = { ...base, style: { ...base.style, captions: { ...base.style.captions, style: { ...base.style.captions.style, ...patch } } } }
    if (live) editor.preview(next)
    else editor.commit(next)
  }

  return (
    <>
      <ConsentDialog request={consent} />
      <Section title="Transcript">
        {!source ? (
          <p className="text-[11px] leading-5 text-muted-foreground">This take has no sound to transcribe. Record with the microphone or with tab audio.</p>
        ) : (
          <>
            <Choice<WhisperModelId> label="Model" value={settings.model} onChange={(value) => setSettings({ model: value })}
              options={WHISPER_MODELS.map((item) => ({ value: item.id, label: item.name.replace("Whisper ", ""), title: item.summary, disabled: busy }))} />
            <label className="block">
              <span className="mb-1.5 block text-[11px] text-muted-foreground">Spoken language</span>
              <select value={settings.language} disabled={busy} onChange={(event) => setSettings({ language: event.target.value })} className="h-11 w-full rounded-lg border border-border bg-background/50 px-2 text-[12px] outline-none focus:border-foreground/40 dark:[color-scheme:dark] @4xl:h-8">
                <option value="auto">Detect automatically</option>
                {LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {cache && (cache.ready
              ? <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground" data-testid="model-status"><CheckCircle2 className="size-3.5 text-emerald-500" aria-hidden="true" /> {model.name} is in this browser</p>
              : <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground" data-testid="model-status"><CloudDownload className="size-3.5" aria-hidden="true" /> {formatMegabytes(cache.missingBytes || downloadBytes(model, speech.device))} to download the first time</p>)}
            {tooLong && <p className="text-[11px] text-amber-600 dark:text-amber-400">Transcripts work on up to {MAX_TRANSCRIBE_SECONDS / 60} minutes of sound.</p>}
            {run ? (
              <div className="space-y-2" aria-live="polite">
                <p className="flex justify-between gap-3 text-[11px] text-muted-foreground"><span className="truncate">{describeRun(run).label}</span><span className="tabular-nums">{Math.round(describeRun(run).value * 100)}%</span></p>
                <ProgressBar value={describeRun(run).value} label={describeRun(run).label} />
                <button type="button" className={softButton} onClick={speech.cancel}><Square className="size-3.5" aria-hidden="true" /> Stop</button>
              </div>
            ) : (
              <button type="button" className={cn(softButton, "w-full")} disabled={busy || tooLong} onClick={() => void transcribe()}>{transcript ? "Transcribe again" : `Transcribe the ${source.kind === "mic" ? "microphone" : "recording"}`}</button>
            )}
            {speech.error && <p className="text-[11px] text-red-600 dark:text-red-400" role="alert">{speech.error}</p>}
            {speech.notice && <p className="text-[11px] text-muted-foreground">{speech.notice}</p>}
          </>
        )}
      </Section>

      {transcript && (
        <Section title={`${transcript.words.length} words`} action={
          <button type="button" className="flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:size-7" aria-label="Remove transcript" title="Remove transcript" onClick={() => editor.commit((value) => ({ ...value, transcript: null }))}><Trash2 className="size-3.5" aria-hidden="true" /></button>
        }>
          <Words doc={doc} anchor={anchor} focus={focus} onSelect={(index, extend) => { if (extend && anchor !== null) setFocus(index); else { setAnchor(index); setFocus(index) } }} onCut={cutSelection} />
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={softButton} disabled={!selected} onClick={cutSelection} title="Delete or Backspace"><Scissors className="size-3.5" aria-hidden="true" /> Cut or restore words</button>
            <button type="button" className={softButton} onClick={() => save("srt")}><Download className="size-3.5" aria-hidden="true" /> SRT</button>
            <button type="button" className={softButton} onClick={() => save("vtt")}><Download className="size-3.5" aria-hidden="true" /> VTT</button>
          </div>
          <p className="text-[10px] leading-4 text-muted-foreground">Whisper times whole phrases; each word’s time within its phrase is estimated, so check cuts on the preview.</p>
        </Section>
      )}

      {transcript && (
        <Section title="Captions in the video">
          <SwitchRow label="Burn in captions" checked={captions.burn} onChange={(burn) => setCaptions({ burn })} />
          {captions.burn && (
            <>
              <SliderRow label="Size" value={Math.round(captions.style.fontSize * 1000) / 10} min={2} max={12} step={0.5} format={(value) => `${value}%`} onChange={(value) => setCaptionStyle({ fontSize: value / 100 }, true)} onCommit={(value) => setCaptionStyle({ fontSize: value / 100 })} />
              <Choice label="Position" value={captions.style.position} onChange={(position) => setCaptionStyle({ position })} options={[{ value: "bottom", label: "Bottom" }, { value: "top", label: "Top" }]} />
              <SwitchRow label="Backdrop" checked={captions.style.background} onChange={(background) => setCaptionStyle({ background })} />
            </>
          )}
        </Section>
      )}
    </>
  )
}

function Words({ doc, anchor, focus, onSelect, onCut }: { doc: ScreenProject; anchor: number | null; focus: number | null; onSelect: (index: number, extend: boolean) => void; onCut: () => void }) {
  const words = doc.transcript!.words
  const player = React.useContext(PlayerContext)
  const from = anchor !== null && focus !== null ? Math.min(anchor, focus) : -1
  const to = anchor !== null && focus !== null ? Math.max(anchor, focus) : -2
  return (
    <div
      className="max-h-[40svh] overflow-y-auto rounded-lg border border-border bg-background/40 p-2 text-[12.5px] leading-7 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      tabIndex={0}
      role="listbox"
      aria-label="Transcript: click a word, Shift-click to select more, Delete to cut"
      aria-multiselectable="true"
      data-testid="transcript"
      onKeyDown={(event) => {
        if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); event.stopPropagation(); onCut() }
      }}
    >
      {words.map((word, index) => {
        const cut = wordIsCut(doc, word)
        const chosen = index >= from && index <= to
        const breakBefore = index > 0 && words[index - 1].phrase !== word.phrase
        return (
          <React.Fragment key={`${word.start}-${index}`}>
            {breakBefore ? " " : index > 0 ? " " : null}
            <span
              role="option"
              aria-selected={chosen}
              data-word={index}
              data-cut={cut ? "true" : "false"}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                onSelect(index, event.shiftKey)
                if (player && !event.shiftKey) { player.pause(); player.seek(word.start + 0.01) }
                ;(event.currentTarget.parentElement as HTMLElement).focus()
              }}
              className={cn(
                "cursor-pointer rounded px-0.5 py-0.5 transition-colors",
                cut ? "text-red-600/70 line-through decoration-red-500/70 dark:text-red-400/70" : "text-foreground hover:bg-foreground/[0.07]",
                chosen && "bg-[#6c55ff]/20",
              )}
            >
              {word.text}
            </span>
          </React.Fragment>
        )
      })}
    </div>
  )
}
