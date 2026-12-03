/** Messages between the page and the translation worker (lib/speech/runtime/translate.worker.ts). */

export type TranslateRequest = {
  /** Target language; picks the model from lib/speech/model/translation.ts. */
  target: string
  /** English texts, one per caption phrase. */
  texts: string[]
}

export type TranslateEvent =
  | { type: "download"; file: string; loaded: number; total: number }
  | { type: "stage"; stage: "loading" | "translating" }
  /** `done` of `total` texts translated. */
  | { type: "progress"; done: number; total: number }

export type TranslateReply =
  | { type: "event"; event: TranslateEvent }
  | { type: "done"; texts: string[] }
  | { type: "error"; message: string }
