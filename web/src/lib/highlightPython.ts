/**
 * Lightweight Python syntax highlighter for the streamed code panel
 * (Task 12, docs/DESIGN.md "The result view details -> Code panel": "a
 * lightweight highlighter; do not pull a heavy IDE lib"). This is a single
 * regex tokenizer, not a real parser -- good enough to color keywords,
 * strings, comments, and numbers in the Scanpy snippets Claude writes,
 * without a Prism/Shiki/highlight.js dependency.
 *
 * Operates one line at a time (CodePanel splits `code` on '\n' first), so
 * the tokenizer never has to reason about multi-line strings or `#` inside
 * a string spanning a line break -- an acceptable simplification for a
 * "trust, don't verify syntax" code trust panel, not an editor.
 */

export type TokenType = 'keyword' | 'string' | 'comment' | 'number' | 'plain'

export interface Token {
  text: string
  type: TokenType
}

const KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await',
  'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except',
  'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is',
  'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try',
  'while', 'with', 'yield',
])

// Alternation order matters: comment first (greedy to end of line), then
// quoted strings, then numbers, then identifiers, then whitespace runs,
// then a catch-all punctuation run. Every alternative consumes at least
// one character, so the exec loop below can never stall on a zero-width
// match.
const TOKEN_PATTERN =
  /(#.*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|(\s+)|([^\sA-Za-z0-9_]+)/g

/** Tokenizes a single line (no '\n') of Python source for highlighting. */
export function highlightLine(line: string): Token[] {
  const tokens: Token[] = []
  TOKEN_PATTERN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TOKEN_PATTERN.exec(line)) !== null) {
    const [full, comment, string, number, ident, whitespace, punct] = match
    if (comment) tokens.push({ text: comment, type: 'comment' })
    else if (string) tokens.push({ text: string, type: 'string' })
    else if (number) tokens.push({ text: number, type: 'number' })
    else if (ident) tokens.push({ text: ident, type: KEYWORDS.has(ident) ? 'keyword' : 'plain' })
    else if (whitespace) tokens.push({ text: whitespace, type: 'plain' })
    else if (punct) tokens.push({ text: punct, type: 'plain' })
    else tokens.push({ text: full, type: 'plain' })
  }
  return tokens
}
