// A small LaTeX highlighter for the editor: commands, comments, maths and brackets, one line at a time.
// Inline maths ($…$, $$…$$) is tracked within a line; a % after a backslash is a literal percent sign.

export type TokenKind = "text" | "command" | "comment" | "math" | "bracket"
export type Token = { kind: TokenKind; text: string }

export function highlightLine(line: string): Token[] {
  const tokens: Token[] = []
  const push = (kind: TokenKind, text: string) => {
    if (!text) return
    const last = tokens[tokens.length - 1]
    if (last && last.kind === kind) last.text += text
    else tokens.push({ kind, text })
  }
  let inMath = false
  let index = 0
  while (index < line.length) {
    const character = line[index]
    if (character === "%") { push("comment", line.slice(index)); break }
    if (character === "\\") {
      const command = /^\\(?:[A-Za-z@]+\*?|.?)/.exec(line.slice(index))![0]
      push("command", command)
      index += command.length
      continue
    }
    if (character === "$") {
      const delimiter = line[index + 1] === "$" ? "$$" : "$"
      push("math", delimiter)
      inMath = !inMath
      index += delimiter.length
      continue
    }
    if ("{}[]".includes(character)) { push("bracket", character); index++; continue }
    push(inMath ? "math" : "text", character)
    index++
  }
  return tokens
}
