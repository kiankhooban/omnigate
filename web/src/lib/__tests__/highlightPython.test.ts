import { describe, expect, it } from 'vitest'
import { highlightLine } from '../highlightPython'

describe('highlightLine() lightweight Python tokenizer', () => {
  it('marks a keyword distinctly from a plain identifier', () => {
    const tokens = highlightLine('import scanpy as sc')
    expect(tokens.find((t) => t.text === 'import')?.type).toBe('keyword')
    expect(tokens.find((t) => t.text === 'as')?.type).toBe('keyword')
    expect(tokens.find((t) => t.text === 'scanpy')?.type).toBe('plain')
    expect(tokens.find((t) => t.text === 'sc')?.type).toBe('plain')
  })

  it('marks a quoted string (single and double) as a string token', () => {
    const tokens = highlightLine(`x = 'STAT2' + "control"`)
    expect(tokens.find((t) => t.text === "'STAT2'")?.type).toBe('string')
    expect(tokens.find((t) => t.text === '"control"')?.type).toBe('string')
  })

  it('marks a trailing comment as a comment token, not code', () => {
    const tokens = highlightLine('adata.X = adata.X.toarray()  # dense for stats')
    const comment = tokens.find((t) => t.type === 'comment')
    expect(comment?.text).toBe('# dense for stats')
  })

  it('marks integers and decimals as number tokens', () => {
    const tokens = highlightLine('threshold = 0.05')
    expect(tokens.find((t) => t.text === '0.05')?.type).toBe('number')
  })

  it('round-trips: concatenating every token text reproduces the original line', () => {
    const line = "sc.pp.filter_cells(adata, min_genes=200)  # QC threshold"
    const tokens = highlightLine(line)
    expect(tokens.map((t) => t.text).join('')).toBe(line)
  })

  it('returns no tokens for an empty line', () => {
    expect(highlightLine('')).toEqual([])
  })
})
