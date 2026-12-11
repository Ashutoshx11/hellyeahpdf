"use client"

import * as React from "react"
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete"
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment } from "@codemirror/commands"
import { bracketMatching, HighlightStyle, indentOnInput, StreamLanguage, syntaxHighlighting } from "@codemirror/language"
import { stex } from "@codemirror/legacy-modes/mode/stex"
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint"
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from "@codemirror/search"
import { EditorSelection, EditorState, type Extension } from "@codemirror/state"
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, placeholder } from "@codemirror/view"
import { tags } from "@lezer/highlight"

import { COMMANDS, ENVIRONMENTS, PACKAGES } from "../model/completions"

export type CompletionSources = {
  labels: string[]
  bibEntries: Array<{ key: string; detail: string }>
  /** Project paths, for \includegraphics, \input and \addbibresource. */
  files: string[]
  commands: string[]
  environments: string[]
}

export type EditorProblem = { line: number; message: string; severity: "error" | "warning" }

export type LatexCodeEditorHandle = {
  goToLine: (line: number) => void
  /** The 1-based line the cursor is on. */
  cursorLine: () => number
  focus: () => void
  openSearch: () => void
}

type Props = {
  ref?: React.Ref<LatexCodeEditorHandle>
  /** Which file is open; each file keeps its own undo history and cursor. */
  path: string
  value: string
  onChange: (path: string, value: string) => void
  onCompile: () => void
  problems: EditorProblem[]
  completions: CompletionSources
  label: string
  describedBy?: string
}

const highlight = HighlightStyle.define([
  { tag: tags.tagName, class: "text-rose-700 dark:text-rose-300" },
  { tag: tags.keyword, class: "text-sky-700 dark:text-sky-300" },
  { tag: tags.atom, class: "text-violet-700 dark:text-violet-300" },
  { tag: tags.number, class: "text-emerald-700 dark:text-emerald-300" },
  { tag: tags.special(tags.variableName), class: "text-sky-700 dark:text-sky-300" },
  { tag: tags.bracket, class: "text-amber-700 dark:text-amber-300" },
  { tag: tags.comment, class: "italic text-muted-foreground" },
  { tag: tags.invalid, class: "text-destructive underline decoration-wavy" },
])

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "13px", color: "var(--foreground)", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.55" },
  ".cm-content": { caretColor: "var(--foreground)", padding: "10px 0" },
  ".cm-line": { padding: "0 12px 0 6px" },
  ".cm-gutters": { backgroundColor: "color-mix(in oklab, var(--muted) 35%, transparent)", color: "color-mix(in oklab, var(--muted-foreground) 80%, transparent)", border: "none", borderRight: "1px solid var(--border)" },
  ".cm-activeLine": { backgroundColor: "color-mix(in oklab, var(--foreground) 4%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "color-mix(in oklab, var(--foreground) 6%, transparent)", color: "var(--foreground)" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": { backgroundColor: "color-mix(in oklab, var(--ring) 28%, transparent) !important" },
  ".cm-cursor": { borderLeftColor: "var(--foreground)" },
  ".cm-matchingBracket": { backgroundColor: "color-mix(in oklab, var(--ring) 22%, transparent)", outline: "1px solid color-mix(in oklab, var(--ring) 45%, transparent)" },
  ".cm-nonmatchingBracket": { color: "var(--destructive)" },
  ".cm-searchMatch": { backgroundColor: "color-mix(in oklab, gold 35%, transparent)" },
  ".cm-searchMatch-selected": { backgroundColor: "color-mix(in oklab, orange 45%, transparent)" },
  ".cm-tooltip": { backgroundColor: "var(--popover)", color: "var(--popover-foreground)", border: "1px solid var(--border)", borderRadius: "10px", overflow: "hidden", boxShadow: "0 8px 24px rgb(0 0 0 / 0.12)" },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-mono)", fontSize: "12px", maxHeight: "16em" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "color-mix(in oklab, var(--ring) 30%, transparent)", color: "var(--foreground)" },
  ".cm-completionDetail": { fontFamily: "var(--font-sans, inherit)", fontStyle: "normal", opacity: "0.7", marginLeft: "0.75em" },
  ".cm-panels": { backgroundColor: "var(--card)", color: "var(--card-foreground)", borderColor: "var(--border)" },
  ".cm-panel.cm-search": { padding: "8px 10px", fontSize: "12px" },
  ".cm-panel.cm-search input, .cm-panel.cm-search button": { fontSize: "12px", borderRadius: "6px" },
  ".cm-textfield": { border: "1px solid var(--border)", backgroundColor: "var(--background)", color: "var(--foreground)", padding: "3px 6px" },
  ".cm-button": { backgroundImage: "none", backgroundColor: "var(--background)", border: "1px solid var(--border)", color: "var(--foreground)", padding: "3px 8px" },
  ".cm-diagnostic-error": { borderLeftColor: "var(--destructive)" },
  ".cm-lintRange-error": { backgroundImage: "none", textDecoration: "underline wavy color-mix(in oklab, red 70%, var(--foreground))", textUnderlineOffset: "3px" },
  ".cm-lint-marker": { width: "0.9em", height: "0.9em" },
})

const latex = StreamLanguage.define(stex)

const commandOptions: Completion[] = COMMANDS.map((command) => command.snippet
  ? snippetCompletion(command.snippet, { label: `\\${command.name}`, detail: command.detail, type: command.math ? "constant" : "keyword" })
  : { label: `\\${command.name}`, detail: command.detail, type: command.math ? "constant" : "keyword" })

/** The text of the argument being typed after `\name{` on this line, or null if the cursor isn't in one. */
function argumentBefore(context: CompletionContext) {
  const line = context.state.doc.lineAt(context.pos)
  const before = line.text.slice(0, context.pos - line.from)
  return before.match(/\\([a-zA-Z]+\*?)\s*(?:\[[^\]]*\])?\s*\{([^{}]*)$/)
}

function completionsFor(sources: () => CompletionSources) {
  return (context: CompletionContext): CompletionResult | null => {
    const argument = argumentBefore(context)
    if (argument) {
      const [, command, typed] = argument
      // Within an argument, complete the last comma-separated item.
      const item = typed.slice(typed.lastIndexOf(",") + 1).trimStart()
      const from = context.pos - item.length
      const data = sources()
      let options: Completion[] = []
      if (command === "begin" || command === "end") {
        options = [...ENVIRONMENTS.map((environment) => environment.name), ...data.environments].map((name) => ({ label: name, type: "type", detail: ENVIRONMENTS.find((environment) => environment.name === name)?.detail }))
        if (command === "begin") {
          options = options.map((option) => {
            const known = ENVIRONMENTS.find((environment) => environment.name === option.label)
            return snippetCompletion(`${option.label}}\n\t${known?.body ?? "${}"}\n\\end{${option.label}}`, { label: option.label, detail: option.detail, type: "type" })
          })
          // The snippet writes the closing brace itself; drop one the editor already added.
          const next = context.state.sliceDoc(context.pos, context.pos + 1)
          if (next === "}") return { from, to: context.pos + 1, options, validFor: /^[\w*]*$/ }
        }
      } else if (/^(ref|eqref|pageref|cref|Cref|autoref|nameref|vref)$/.test(command)) {
        options = data.labels.map((label) => ({ label, type: "variable" }))
      } else if (/cite/i.test(command)) {
        options = data.bibEntries.map((entry) => ({ label: entry.key, detail: entry.detail, type: "text" }))
      } else if (command === "includegraphics") {
        options = data.files.filter((path) => /\.(png|jpe?g|pdf)$/i.test(path)).map((path) => ({ label: path, type: "text" }))
      } else if (command === "input" || command === "include" || command === "subfile") {
        options = data.files.filter((path) => /\.tex$/i.test(path)).map((path) => ({ label: path.replace(/\.tex$/i, ""), type: "text" }))
      } else if (command === "bibliography") {
        options = data.files.filter((path) => /\.bib$/i.test(path)).map((path) => ({ label: path.replace(/\.bib$/i, ""), type: "text" }))
      } else if (command === "addbibresource") {
        options = data.files.filter((path) => /\.bib$/i.test(path)).map((path) => ({ label: path, type: "text" }))
      } else if (command === "usepackage" || command === "RequirePackage") {
        options = PACKAGES.map((name) => ({ label: name, type: "namespace" }))
      }
      if (!options.length) return null
      return { from, options, validFor: /^[^,{}\s]*$/ }
    }
    const word = context.matchBefore(/\\[a-zA-Z@]*\*?|\\[[(]?/)
    if (!word || (word.from === word.to && !context.explicit)) return null
    const own = sources().commands.map((name) => ({ label: `\\${name}`, detail: "Defined in this project", type: "function" }))
    return { from: word.from, options: [...own, ...commandOptions], validFor: /^\\[a-zA-Z@]*\*?$/ }
  }
}

type Handlers = { onChange: Props["onChange"]; onCompile: () => void; completions: CompletionSources }

/** Everything but the document, shared by every file's state. Reads the latest handlers through refs. */
function editorExtensions(handlers: { current: Handlers }, path: { current: string }): Extension {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    drawSelection(),
    indentOnInput(),
    bracketMatching(),
    // LaTeX quotes are `` and '', so only brackets and $ close themselves.
    EditorState.languageData.of(() => [{ closeBrackets: { brackets: ["(", "[", "{", "$"] } }]),
    closeBrackets(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    search({ top: true }),
    autocompletion({ override: [completionsFor(() => handlers.current.completions)], icons: false, activateOnTyping: true }),
    lintGutter(),
    latex,
    syntaxHighlighting(highlight),
    theme,
    EditorView.lineWrapping,
    EditorState.tabSize.of(2),
    placeholder("Write LaTeX here, or start from a template."),
    EditorView.contentAttributes.of({ spellcheck: "true", autocorrect: "off", autocapitalize: "off" }),
    keymap.of([
      { key: "Mod-Enter", run: () => { handlers.current.onCompile(); return true }, preventDefault: true },
      { key: "Mod-s", run: () => { handlers.current.onCompile(); return true }, preventDefault: true },
      { key: "Mod-/", run: toggleComment },
      ...closeBracketsKeymap,
      ...completionKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...defaultKeymap,
      indentWithTab,
    ]),
    // Files dropped on the editor join the project (the page handles the drop); don't also paste them in as text.
    EditorView.domEventHandlers({ drop: (event) => Boolean(event.dataTransfer?.files.length) }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) handlers.current.onChange(path.current, update.state.doc.toString())
    }),
  ]
}

/** The state for one file: everything but the document is shared. */
function createState(doc: string, extensions: Extension) {
  return EditorState.create({ doc, extensions })
}

export function LatexCodeEditor({ ref, path, value, onChange, onCompile, problems, completions, label, describedBy }: Props) {
  const hostRef = React.useRef<HTMLDivElement>(null)
  const viewRef = React.useRef<EditorView | null>(null)
  const statesRef = React.useRef(new Map<string, EditorState>())
  const pathRef = React.useRef(path)
  const extensionsRef = React.useRef<Extension>([])
  const handlers = React.useRef({ onChange, onCompile, completions })
  React.useEffect(() => { handlers.current = { onChange, onCompile, completions } })


  // Create the view once; switch files by swapping states.
  React.useEffect(() => {
    if (!hostRef.current) return
    const extensions = editorExtensions(handlers, pathRef)
    extensionsRef.current = extensions
    const state = createState(value, extensions)
    statesRef.current.set(path, state)
    const view = new EditorView({ state, parent: hostRef.current })
    viewRef.current = view
    pathRef.current = path
    const states = statesRef.current
    return () => { view.destroy(); viewRef.current = null; states.clear() }
    // Only on mount; files and values are synced below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A different file opened: keep the old one's state (undo history, cursor), restore or create the new one's.
  React.useEffect(() => {
    const view = viewRef.current
    if (!view || pathRef.current === path) return
    statesRef.current.set(pathRef.current, view.state)
    const kept = statesRef.current.get(path)
    pathRef.current = path
    view.setState(kept && kept.doc.toString() === value ? kept : createState(value, extensionsRef.current))
  }, [path, value])

  // The label names the open file; set on the DOM so changing it doesn't rebuild the editor.
  React.useEffect(() => {
    const content = viewRef.current?.contentDOM
    if (!content) return
    content.setAttribute("aria-label", label)
    if (describedBy) content.setAttribute("aria-describedby", describedBy)
  }, [label, describedBy, path])

  // The value changed from outside (a template, an opened file, Undo): replace the text, as one undoable change.
  React.useEffect(() => {
    const view = viewRef.current
    if (!view || pathRef.current !== path) return
    const current = view.state.doc.toString()
    if (current === value) return
    view.dispatch({ changes: { from: 0, to: current.length, insert: value }, selection: EditorSelection.cursor(Math.min(view.state.selection.main.head, value.length)) })
  }, [path, value])

  // Errors and warnings from the last compile, for this file.
  React.useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const doc = view.state.doc
    const diagnostics: Diagnostic[] = problems
      .filter((problem) => problem.line >= 1 && problem.line <= doc.lines)
      .map((problem) => {
        const line = doc.line(problem.line)
        return { from: line.from, to: Math.max(line.from, line.to), severity: problem.severity, message: problem.message }
      })
    view.dispatch(setDiagnostics(view.state, diagnostics))
  }, [problems, path])

  React.useImperativeHandle(ref, () => ({
    goToLine(line: number) {
      const view = viewRef.current
      if (!view) return
      const target = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines))
      view.dispatch({ selection: EditorSelection.cursor(target.from), effects: EditorView.scrollIntoView(target.from, { y: "center" }) })
      view.focus()
    },
    cursorLine() {
      const view = viewRef.current
      return view ? view.state.doc.lineAt(view.state.selection.main.head).number : 1
    },
    focus() { viewRef.current?.focus() },
    openSearch() { if (viewRef.current) openSearchPanel(viewRef.current) },
  }), [])

  return <div ref={hostRef} className="h-full min-h-0 overflow-hidden" data-latex-editor="" />
}
