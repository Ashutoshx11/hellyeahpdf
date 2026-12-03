"use client"

import * as React from "react"
import { CheckCircle2, CloudDownload, Download, Languages, Square, Trash2 } from "lucide-react"

import { ConsentDialog } from "@/components/media-tools/speech-consent"
import type { Transcription } from "@/components/media-tools/use-transcription"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { CaptionCue } from "@/lib/media/model/captions"
import { toSrt, toVtt } from "@/lib/speech/model/cues"
import { TRANSLATION_TARGETS, translationBytes, translationModelFor } from "@/lib/speech/model/translation"
import { formatMegabytes, languageName } from "@/lib/speech/model/whisper"
import { translationCacheState } from "@/lib/speech/runtime/translation-cache"
import type { ModelCacheState } from "@/lib/speech/runtime/model-cache"
import { cn } from "@/lib/utils"

import { fileStem, type ScreenProject, type Source, type Transcript } from "../model/project"
import { subtitleCues, type CaptionTranslation } from "../model/captions-style"
import { useCaptionTranslation } from "../hooks/use-caption-translation"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import { clock, ProgressBar, Section, softButton, SwitchRow } from "./ui"

/** The transcript's phrases as cues (source seconds), cut words included: what gets translated. */
export function transcriptPhrases(transcript: Transcript): CaptionCue[] {
  const cues: CaptionCue[] = []
  for (const word of transcript.words) {
    const last = cues.at(-1) as (CaptionCue & { phrase: number }) | undefined
    if (last && last.phrase === word.phrase) { last.end = word.end; last.text += ` ${word.text}` }
    else cues.push({ start: word.start, end: word.end, text: word.text, phrase: word.phrase } as CaptionCue & { phrase: number })
  }
  return cues.map(({ start, end, text }) => ({ start, end, text }))
}

/**
 * Translated captions, as OpenScreen has them: English from any language with Whisper's own "translate" task, and
 * German, French, Spanish or Italian from English with an OPUS-MT model. Every translated phrase can be edited; the
 * translation can be shown in the burned-in captions and saved as SRT or VTT.
 */
export function TranslationSection({ editor, doc, speech, source, onNotice }: {
  editor: ScreenEditor
  doc: ScreenProject
  speech: Transcription
  source: Source | null
  onNotice: (text: string, error?: boolean) => void
}) {
  const transcript = doc.transcript!
  const translation = transcript.translation ?? null
  const spoken = transcript.language
  const targets = TRANSLATION_TARGETS.filter(([code]) => code !== spoken)
  const [target, setTarget] = React.useState(() => translation?.language && translation.language !== spoken ? translation.language : targets[0][0])
  const mt = useCaptionTranslation()
  const model = translationModelFor(target)
  const [cached, setCached] = React.useState<{ target: string; state: ModelCacheState } | null>(null)
  const cache = cached?.target === target ? cached.state : null
  const busy = speech.running || speech.consent !== null || mt.run !== null || mt.consent !== null
  // English first through Whisper when the speech isn't English and there's no English translation to start from.
  const viaWhisper = spoken !== "en" && !(translation?.language === "en" && target !== "en")

  React.useEffect(() => {
    let live = true
    if (model) void translationCacheState(model).then((state) => { if (live) setCached({ target: model.target, state }) })
    return () => { live = false }
  }, [model, mt.run])

  const store = (next: CaptionTranslation) => editor.commit((value) => value.transcript ? { ...value, transcript: { ...value.transcript, translation: next } } : value)

  async function translate() {
    let english: CaptionCue[] | null = spoken === "en" ? transcriptPhrases(transcript) : translation?.language === "en" ? translation.cues : null
    let englishModel = ""
    if (!english || target === "en") {
      if (!source) return onNotice("The recording’s sound is missing.", true)
      const blob = editor.media.get(source.id)
      if (!blob) return onNotice("The recording’s sound is missing.", true)
      const result = await speech.transcribe(new File([blob], source.name, { type: source.type }), { task: "translate", language: spoken })
      if (!result) return
      const offset = source.kind === "mic" ? source.offset : 0
      english = result.cues.filter((cue) => cue.text.trim()).map((cue) => ({ start: round(cue.start + offset), end: round(cue.end + offset), text: cue.text.trim() }))
      englishModel = `${result.model}, translate`
      if (target === "en") {
        store({ language: "en", model: englishModel, cues: english, show: true })
        onNotice(`Translated ${english.length} phrase${english.length === 1 ? "" : "s"} into English with ${result.model}.`)
        return
      }
    }
    if (!model || !english.length) return
    const texts = await mt.translate(model, english.map((cue) => cue.text))
    if (!texts) return
    const cues = english.map((cue, index) => ({ ...cue, text: texts[index] ?? "" }))
    store({ language: model.target, model: englishModel ? `${englishModel} + ${model.name}` : model.name, cues, show: true })
    onNotice(`Translated ${cues.length} phrase${cues.length === 1 ? "" : "s"} into ${model.language}.`)
  }

  const save = (format: "srt" | "vtt") => {
    if (!translation) return
    const shown = { ...doc, transcript: { ...transcript, translation: { ...translation, show: true } } }
    const cues = subtitleCues(shown)
    const body = format === "srt" ? toSrt(cues) : toVtt(cues)
    downloadPdfArtifact(new Blob([body], { type: `${format === "srt" ? "application/x-subrip" : "text/vtt"};charset=utf-8` }), `${fileStem(doc.name)}.${translation.language}.${format}`)
  }

  const download = model ? (cache?.ready ? null : cache?.missingBytes || translationBytes(model)) : null
  const run = mt.run
  const runLabel = run ? (run.stage === "loading" ? (run.fetching ? "Downloading the translation model" : "Loading the translation model") : `Translating · ${run.done} of ${run.total}`) : ""
  const runValue = run ? (run.stage === "loading" ? run.download : run.total ? run.done / run.total : 0) : 0

  return (
    <Section title="Translation" action={translation ? (
      <button type="button" className="flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:size-7" aria-label="Remove translation" title="Remove translation"
        onClick={() => editor.commit((value) => value.transcript ? { ...value, transcript: { ...value.transcript, translation: undefined } } : value)}><Trash2 className="size-3.5" aria-hidden="true" /></button>
    ) : undefined}>
      <ConsentDialog request={mt.consent} />
      <label className="block">
        <span className="mb-1.5 block text-[11px] text-muted-foreground">Translate the {languageName(spoken)} captions into</span>
        <select value={target} disabled={busy} onChange={(event) => setTarget(event.target.value)} data-testid="translation-target"
          className="h-11 w-full rounded-lg border border-border bg-background/50 px-2 text-[12px] outline-none focus:border-foreground/40 dark:[color-scheme:dark] @4xl:h-8">
          {targets.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </label>
      <p className="text-[11px] leading-4 text-muted-foreground" data-testid="translation-route">
        {target === "en" ? "Whisper translates the speech into English itself." : viaWhisper ? `Whisper translates the speech into English, then ${model?.name} translates that.` : `${model?.name}.`}
        {model && <> Licence: {model.license.split(" (")[0]}.</>}
      </p>
      {model && cache && (download === null
        ? <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground" data-testid="translation-model-status"><CheckCircle2 className="size-3.5 text-emerald-500" aria-hidden="true" /> {model.name} is in this browser</p>
        : <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground" data-testid="translation-model-status"><CloudDownload className="size-3.5" aria-hidden="true" /> {formatMegabytes(download)} to download the first time</p>)}
      {run ? (
        <div className="space-y-2" aria-live="polite">
          <p className="flex justify-between gap-3 text-[11px] text-muted-foreground"><span className="truncate">{runLabel}</span><span className="tabular-nums">{Math.round(runValue * 100)}%</span></p>
          <ProgressBar value={runValue} label={runLabel} />
          <button type="button" className={softButton} onClick={mt.cancel}><Square className="size-3.5" aria-hidden="true" /> Stop</button>
        </div>
      ) : (
        <button type="button" className={cn(softButton, "w-full")} disabled={busy || (target === "en" && !source)} onClick={() => void translate()} data-testid="translate">
          <Languages className="size-3.5" aria-hidden="true" /> {translation ? "Translate again" : "Translate captions"}
        </button>
      )}
      {mt.error && <p className="text-[11px] text-red-600 dark:text-red-400" role="alert">{mt.error}</p>}

      {translation && (
        <>
          <SwitchRow label={`Show ${languageName(translation.language)} in the captions`} checked={translation.show}
            onChange={(show) => store({ ...translation, show })} />
          <TranslatedCues translation={translation} onChange={(cues) => store({ ...translation, cues })} />
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={softButton} onClick={() => save("srt")}><Download className="size-3.5" aria-hidden="true" /> {translation.language.toUpperCase()} SRT</button>
            <button type="button" className={softButton} onClick={() => save("vtt")}><Download className="size-3.5" aria-hidden="true" /> {translation.language.toUpperCase()} VTT</button>
          </div>
          <p className="text-[11px] leading-4 text-muted-foreground">Made on this device by {translation.model}. Machine translation makes mistakes: read it through, and edit any phrase above.</p>
        </>
      )}
    </Section>
  )
}

/** Every translated phrase as an editable field; a change is one undo step, made when the field loses focus. */
function TranslatedCues({ translation, onChange }: { translation: CaptionTranslation; onChange: (cues: CaptionCue[]) => void }) {
  return (
    <ol className="max-h-[36svh] space-y-1.5 overflow-y-auto rounded-lg border border-border bg-background/40 p-2" data-testid="translated-cues" aria-label="Translated captions">
      {translation.cues.map((cue, index) => (
        <li key={`${cue.start}-${index}-${cue.text}`} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2">
          <span className="pt-1.5 text-[11px] text-muted-foreground tabular-nums">{clock(cue.start)}</span>
          <textarea
            defaultValue={cue.text}
            rows={Math.min(4, Math.max(1, Math.ceil(cue.text.length / 34)))}
            lang={translation.language}
            aria-label={`Translated caption at ${clock(cue.start)}`}
            className="w-full resize-none rounded-md border border-transparent bg-transparent px-1.5 py-1 text-[12px] leading-5 outline-none hover:border-border focus:border-foreground/40"
            onBlur={(event) => {
              const text = event.currentTarget.value.replace(/\s+/g, " ").trim()
              if (text === cue.text) return
              onChange(translation.cues.map((item, at) => (at === index ? { ...item, text } : item)))
            }}
          />
        </li>
      ))}
    </ol>
  )
}

const round = (value: number) => Math.round(value * 1000) / 1000
