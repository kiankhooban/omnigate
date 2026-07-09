// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import StatsReadout from '../StatsReadout'

afterEach(() => {
  cleanup()
})

describe('StatsReadout (generic dict renderer -- must not hardcode any key names)', () => {
  it('shape A (a plain summary-stat dict): renders every key generically, first key as the headline', () => {
    render(<StatsReadout result={{ mean_expression: 1.5, n_cells: 320 }} />)

    // Headline: first entry's key (label) and value, emphasized.
    expect(screen.getByText('mean expression')).toBeInTheDocument()
    expect(screen.getByText('1.5')).toBeInTheDocument()
    // Remaining entry still renders.
    expect(screen.getByText('n cells')).toBeInTheDocument()
    expect(screen.getByText('320')).toBeInTheDocument()
  })

  it('shape B (a totally different, permutation-test-shaped dict): renders every key generically, first key as the headline', () => {
    render(
      <StatsReadout
        result={{ observed: 3.2, null_mean: 0.15, null_sd: 0.0421, empirical_p: 0.033, n_perm: 200 }}
      />,
    )

    expect(screen.getByText('observed')).toBeInTheDocument()
    expect(screen.getByText('3.2')).toBeInTheDocument()
    expect(screen.getByText('null mean')).toBeInTheDocument()
    expect(screen.getByText('null sd')).toBeInTheDocument()
    expect(screen.getByText('empirical p')).toBeInTheDocument()
    expect(screen.getByText('n perm')).toBeInTheDocument()
    expect(screen.getByText('200')).toBeInTheDocument()
  })

  it('rounds a long float reasonably instead of dumping full precision', () => {
    render(<StatsReadout result={{ score: 0.033333333333 }} />)
    expect(screen.getByText('0.0333')).toBeInTheDocument()
    expect(screen.queryByText('0.033333333333')).not.toBeInTheDocument()
  })

  it('renders integers without decimals', () => {
    render(<StatsReadout result={{ n_cells: 4200 }} />)
    expect(screen.getByText('4,200')).toBeInTheDocument()
  })

  it('preserves small-but-nonzero floats in scientific notation instead of collapsing them to "0" (honesty: real p-values are routinely far below 1e-4)', () => {
    render(
      <StatsReadout
        result={{ empirical_p: 2.5e-8, adj_pval: 1.234e-10, neg: -0.00003 }}
      />,
    )
    // None of these may render as a bare "0".
    expect(screen.queryByText('0')).not.toBeInTheDocument()
    expect(screen.getByText('2.50e-8')).toBeInTheDocument()
    expect(screen.getByText('1.23e-10')).toBeInTheDocument()
    expect(screen.getByText('-3.00e-5')).toBeInTheDocument()
  })

  it('still formats normal-magnitude numbers cleanly (0, 1, 3.14159, 1550, 0.42)', () => {
    render(
      <StatsReadout
        result={{ a: 3.14159, exact_zero: 0, one: 1, big: 1550, frac: 0.42 }}
      />,
    )
    expect(screen.getByText('3.1416')).toBeInTheDocument()
    expect(screen.getByText('0')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()
    expect(screen.getByText('1,550')).toBeInTheDocument()
    expect(screen.getByText('0.42')).toBeInTheDocument()
  })

  it('promotes the first NUMERIC field to the headline, not merely the first key (a leading array/object is not headlined)', () => {
    const { container } = render(
      <StatsReadout result={{ top_genes: ['IFIT1', 'MX1'], effect_size: 1.2 }} />,
    )
    // The headline slot (the large text-3xl number) holds the numeric
    // field, not the stringified gene list.
    const headline = container.querySelector('.text-3xl')
    expect(headline).toHaveTextContent('1.2')
    expect(headline).not.toHaveTextContent('IFIT1')
    // The array still renders (in the key/value list), just not headlined.
    expect(screen.getByText('[IFIT1, MX1]')).toBeInTheDocument()
  })

  it('when no field is numeric, renders no giant headline and falls back to the plain key/value list', () => {
    const { container } = render(
      <StatsReadout result={{ top_genes: ['IFIT1', 'MX1'], method: 'wilcoxon' }} />,
    )
    expect(container.querySelector('.text-3xl')).not.toBeInTheDocument()
    expect(screen.getByText('top genes')).toBeInTheDocument()
    expect(screen.getByText('[IFIT1, MX1]')).toBeInTheDocument()
    expect(screen.getByText('wilcoxon')).toBeInTheDocument()
  })

  it('handles a nested list value compactly rather than dumping [object Object]', () => {
    render(<StatsReadout result={{ headline: 1, top_genes: ['IFIT1', 'IFIT3', 'MX1'] }} />)
    expect(screen.getByText('[IFIT1, IFIT3, MX1]')).toBeInTheDocument()
  })

  it('handles a nested dict value compactly', () => {
    render(<StatsReadout result={{ headline: 1, thresholds: { low: 0.1, high: 0.9 } }} />)
    expect(screen.getByText('{low: 0.1, high: 0.9}')).toBeInTheDocument()
  })

  it('renders nothing for an empty result dict', () => {
    const { container } = render(<StatsReadout result={{}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('uses a distinct region label when overridden (for the control-panel reuse)', () => {
    render(<StatsReadout result={{ observed: 1 }} label="Negative control stats" />)
    expect(screen.getByRole('region', { name: 'Negative control stats' })).toBeInTheDocument()
  })
})
